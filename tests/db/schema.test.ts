import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const USER_A = '00000000-0000-0000-0000-00000000000a';
const USER_B = '00000000-0000-0000-0000-00000000000b';

/** Minimal stand-ins for what Supabase provides: roles, auth.users and auth.uid(). */
const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;

let db: PGlite;

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const file of readdirSync('supabase/migrations').filter((name) => name.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  await db.exec(`insert into auth.users values ('${USER_A}'), ('${USER_B}')`);
});

after(async () => {
  await db.close();
});

const track = (id: string) => JSON.stringify({ id, title: `Track ${id}` });

/** Runs `fn` as the given role (and user) inside a transaction that is always rolled back. */
async function as<T>(role: 'anon' | 'authenticated' | 'service_role', user: string | null, fn: (q: PGlite) => Promise<T>) {
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user ?? '']);
    return await fn(db);
  } finally {
    await db.exec('rollback');
  }
}

async function rejects(promise: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(promise, (error: Error) => pattern.test(error.message));
}

test('favorites are isolated between users', async () => {
  await db.exec(`insert into favorites (user_id, track_id, track) values ('${USER_A}', '1', '${track('1')}')`);
  try {
    const own = await as('authenticated', USER_A, (q) => q.query('select track_id from favorites'));
    assert.equal(own.rows.length, 1);
    const other = await as('authenticated', USER_B, (q) => q.query('select track_id from favorites'));
    assert.equal(other.rows.length, 0);
  } finally {
    await db.exec('delete from favorites');
  }
});

test('a user cannot write rows for someone else', async () => {
  await rejects(
    as('authenticated', USER_A, (q) =>
      q.query(`insert into favorites (user_id, track_id, track) values ($1, '1', $2)`, [USER_B, track('1')])
    ),
    /row-level security/
  );
});

test('playlists and their tracks are private to the owner', async () => {
  await db.exec(`
    insert into playlists (id, user_id, name) values ('10000000-0000-0000-0000-000000000001', '${USER_A}', 'Mine');
    insert into playlist_tracks (playlist_id, track_id, track, position)
      values ('10000000-0000-0000-0000-000000000001', '1', '${track('1')}', 0);
  `);
  try {
    const seen = await as('authenticated', USER_B, async (q) => ({
      playlists: (await q.query('select 1 from playlists')).rows.length,
      tracks: (await q.query('select 1 from playlist_tracks')).rows.length,
    }));
    assert.deepEqual(seen, { playlists: 0, tracks: 0 });
    await rejects(
      as('authenticated', USER_B, (q) =>
        q.query(
          `insert into playlist_tracks (playlist_id, track_id, track, position)
           values ('10000000-0000-0000-0000-000000000001', '2', $1, 1)`,
          [track('2')]
        )
      ),
      /row-level security/
    );
  } finally {
    await db.exec('delete from playlists');
  }
});

test('anon has no access to user tables', async () => {
  await rejects(as('anon', null, (q) => q.query('select * from favorites')), /permission denied/);
});

test('rows must be well formed', async () => {
  await rejects(
    as('authenticated', USER_A, (q) =>
      q.query(`insert into video_choices (user_id, track_id, video_id) values ($1, '1', 'not a video')`, [USER_A])
    ),
    /video_choices/
  );
  await rejects(
    as('authenticated', USER_A, (q) =>
      q.query(`insert into favorites (user_id, track_id, track) values ($1, '1', $2)`, [USER_A, track('2')])
    ),
    /favorites/
  );
});

test('limits: 100 playlists per user and 500 tracks per playlist', async () => {
  await db.exec(`insert into playlists (user_id, name) select '${USER_A}', 'p' || g from generate_series(1, 100) g`);
  try {
    await rejects(
      as('authenticated', USER_A, (q) => q.query(`insert into playlists (user_id, name) values ($1, 'one more')`, [USER_A])),
      /./
    );
    await db.exec(`insert into playlists (user_id, name) values ('${USER_B}', 'fine')`);
  } finally {
    await db.exec('delete from playlists');
  }

  await db.exec(`insert into playlists (id, user_id, name) values ('10000000-0000-0000-0000-000000000002', '${USER_A}', 'Big')`);
  try {
    await db.exec(`
      insert into playlist_tracks (playlist_id, track_id, track, position)
      select '10000000-0000-0000-0000-000000000002', g::text, json_build_object('id', g::text)::jsonb, g
      from generate_series(1, 500) g
    `);
    await rejects(
      db.query(
        `insert into playlist_tracks (playlist_id, track_id, track, position)
         values ('10000000-0000-0000-0000-000000000002', 'x', '{"id":"x"}', 501)`
      ),
      /./
    );
  } finally {
    await db.exec('delete from playlists');
  }
});

test('play history keeps only the 500 most recent entries', async () => {
  try {
    await db.exec(`
      insert into play_history (user_id, track_id, track, played_at)
      select '${USER_A}', g::text, json_build_object('id', g::text)::jsonb, now() - (600 - g) * interval '1 minute'
      from generate_series(1, 520) g
    `);
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from play_history where user_id = '${USER_A}'`);
    assert.equal(rows[0].n, 500);
  } finally {
    await db.exec('delete from play_history');
  }
});

test('video_cache is only reachable by the server', async () => {
  await rejects(as('authenticated', USER_A, (q) => q.query('select * from video_cache')), /permission denied/);
  await as('service_role', null, async (q) => {
    await q.query(`insert into video_cache (track_id, video_ids) values ('1', array['abcdefghijk'])`);
    const { rows } = await q.query('select video_ids from video_cache');
    assert.equal(rows.length, 1);
  });
});

test('consume_resolve counts per user, stops at the limit and is server-only', async () => {
  await rejects(as('authenticated', USER_A, (q) => q.query(`select consume_resolve($1, 3)`, [USER_A])), /permission denied/);

  await db.exec(`set role service_role`);
  try {
    const call = async (user: string) =>
      (await db.query<{ n: number }>(`select consume_resolve($1, 3) as n`, [user])).rows[0].n;
    assert.deepEqual([await call(USER_A), await call(USER_A), await call(USER_A)], [1, 2, 3]);
    assert.equal(await call(USER_A), -1);
    assert.equal(await call(USER_B), 1);
  } finally {
    await db.exec('reset role');
    await db.exec('delete from usage_daily');
  }
});

test('usage_daily is read-only for its owner', async () => {
  await db.exec(`insert into usage_daily (user_id, day, resolves) values ('${USER_A}', current_date, 4), ('${USER_B}', current_date, 1)`);
  try {
    const own = await as('authenticated', USER_A, (q) => q.query<{ resolves: number }>('select resolves from usage_daily'));
    assert.deepEqual(own.rows.map((row) => row.resolves), [4]);
    await rejects(
      as('authenticated', USER_A, (q) => q.query(`update usage_daily set resolves = 0`)),
      /permission denied/
    );
  } finally {
    await db.exec('delete from usage_daily');
  }
});

test('video_cache aceita "não achei" (lista vazia) mas não mais de 5 vídeos', async () => {
  await as('service_role', null, async (q) => {
    await q.query(`insert into video_cache (track_id, video_ids) values ('deezer-1', '{}')`);
    await rejects(q.query(`insert into video_cache (track_id, video_ids) values ('deezer-2', array['a','b','c','d','e','f'])`), /video_cache/);
  });
});

test('refund_resolve devolve uma unidade da cota do dia, sem passar de zero, e é só do servidor', async () => {
  await rejects(as('authenticated', USER_A, (q) => q.query(`select refund_resolve($1)`, [USER_A])), /permission denied/);

  await db.exec(`set role service_role`);
  try {
    const used = async (user: string) =>
      (await db.query<{ resolves: number }>(`select resolves from usage_daily where user_id = $1`, [user])).rows[0]?.resolves;
    await db.query(`select consume_resolve($1, 5)`, [USER_A]);
    await db.query(`select consume_resolve($1, 5)`, [USER_A]);
    await db.query(`select refund_resolve($1)`, [USER_A]);
    assert.equal(await used(USER_A), 1);
    await db.query(`select refund_resolve($1)`, [USER_A]);
    await db.query(`select refund_resolve($1)`, [USER_A]);
    assert.equal(await used(USER_A), 0);
  } finally {
    await db.exec('reset role');
    await db.exec('delete from usage_daily');
  }
});


test('INV-PLAY-15: service_state (o disjuntor da busca do YouTube) só o servidor lê e escreve; app e anônimo não enxergam nada', async () => {
  await as('service_role', null, async (q) => {
    await q.exec(`insert into public.service_state (key, until, reason) values ('youtube_api', now() + interval '6 hours', 'quota')
                  on conflict (key) do update set until = excluded.until`);
    const rows = await q.query<{ reason: string }>(`select reason from public.service_state where key = 'youtube_api'`);
    assert.equal(rows.rows[0].reason, 'quota');
  });
  await as('authenticated', USER_A, async (q) => {
    await assert.rejects(() => q.query('select * from public.service_state'), /permission denied/);
  });
  await as('anon', null, async (q) => {
    await assert.rejects(() => q.query('select * from public.service_state'), /permission denied/);
  });
});

const show = (id: string) => JSON.stringify({ id, title: `Programa ${id}`, author: 'Alguém', coverUrl: 'https://x.example/c.jpg' });

test('INV-POD-06: os programas seguidos são de cada pessoa, o id é numérico e bate com o JSON, e o teto é de 200', async () => {
  await db.exec(`insert into podcast_follows (user_id, show_id, show) values ('${USER_A}', '42', '${show('42')}')`);
  try {
    assert.equal((await as('authenticated', USER_A, (q) => q.query('select show_id from podcast_follows'))).rows.length, 1);
    assert.equal((await as('authenticated', USER_B, (q) => q.query('select show_id from podcast_follows'))).rows.length, 0);
    await as('authenticated', USER_B, async (q) => {
      await rejects(q.query(`insert into podcast_follows (user_id, show_id, show) values ('${USER_A}', '7', '${show('7')}')`), /row-level security/);
    });
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`insert into podcast_follows (user_id, show_id, show) values ('${USER_A}', 'abc', '${show('abc')}')`), /check/);
    });
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`insert into podcast_follows (user_id, show_id, show) values ('${USER_A}', '8', '${show('9')}')`), /check/);
    });
    await as('anon', null, async (q) => {
      await rejects(q.query('select * from podcast_follows'), /permission denied/);
    });
    // 199 more reach the ceiling of 200 for A; the next one is refused
    await as('authenticated', USER_A, async (q) => {
      for (let i = 1000; i < 1199; i += 1) await q.query(`insert into podcast_follows (user_id, show_id, show) values ('${USER_A}', '${i}', '${show(String(i))}')`);
      await rejects(q.query(`insert into podcast_follows (user_id, show_id, show) values ('${USER_A}', '5000', '${show('5000')}')`), /limite de 200/);
    });
  } finally {
    await db.exec(`delete from podcast_follows`);
  }
});

test('INV-POD-07: o progresso de episódios é de cada pessoa, guarda só os 300 mais recentes e recusa posição negativa', async () => {
  const episode = JSON.stringify({ title: 'Ep', audioUrl: 'https://x.example/a.mp3' });
  try {
    await as('authenticated', USER_A, async (q) => {
      await q.query(`insert into podcast_progress (user_id, episode_id, show_id, position, duration, episode) values ('${USER_A}', 'pod-1-a', '1', 120, 3000, '${episode}')`);
      await rejects(q.query(`insert into podcast_progress (user_id, episode_id, position, episode) values ('${USER_A}', 'pod-1-b', -5, '${episode}')`), /check/);
    });
    await db.exec(`insert into podcast_progress (user_id, episode_id, show_id, position, duration, episode) values ('${USER_A}', 'pod-1-a', '1', 120, 3000, '${episode}')`);
    assert.equal((await as('authenticated', USER_A, (q) => q.query('select episode_id from podcast_progress'))).rows.length, 1);
    assert.equal((await as('authenticated', USER_B, (q) => q.query('select episode_id from podcast_progress'))).rows.length, 0);

    for (let i = 0; i < 305; i += 1) {
      await db.exec(`insert into podcast_progress (user_id, episode_id, show_id, position, duration, episode, updated_at) values ('${USER_B}', 'e${i}', '1', 10, 100, '${episode}', now() + interval '${i} seconds')`);
    }
    const kept = await db.query(`select count(*)::int as n from podcast_progress where user_id = '${USER_B}'`);
    assert.equal((kept.rows[0] as { n: number }).n, 300);
    const newest = await db.query(`select 1 from podcast_progress where user_id = '${USER_B}' and episode_id = 'e304'`);
    assert.equal(newest.rows.length, 1);
  } finally {
    await db.exec(`delete from podcast_progress`);
  }
});

test('INV-ADMIN-03: app_days aceita gravação apenas do próprio usuário, bloqueia leitura por clientes e permite leitura pelo service_role', async () => {
  try {
    // User A inserts own day successfully
    await as('authenticated', USER_A, async (q) => {
      await q.query(`insert into public.app_days (user_id, day) values ($1, '2026-11-09')`, [USER_A]);
      // Client (authenticated) cannot read app_days
      await rejects(q.query('select * from public.app_days'), /permission denied/);
    });

    // User A cannot insert for User B
    await as('authenticated', USER_A, async (q) => {
      await rejects(
        q.query(`insert into public.app_days (user_id, day) values ($1, '2026-11-09')`, [USER_B]),
        /row-level security/
      );
    });

    // Anon cannot insert
    await as('anon', null, async (q) => {
      await rejects(q.query(`insert into public.app_days (user_id, day) values ($1, '2026-11-09')`, [USER_A]), /permission denied/);
    });

    // Anon cannot read
    await as('anon', null, async (q) => {
      await rejects(q.query('select * from public.app_days'), /permission denied/);
    });

    // Direct insert to check service_role read
    await db.exec(`insert into public.app_days (user_id, day) values ('${USER_A}', '2026-11-09')`);
    await as('service_role', null, async (q) => {
      const { rows } = await q.query<{ user_id: string; day: string }>('select user_id, day::text from public.app_days');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].user_id, USER_A);
      assert.equal(rows[0].day, '2026-11-09');
    });
  } finally {
    await db.exec('delete from public.app_days');
  }
});

test('INV-FB-01: app_feedback aceita só linha da própria pessoa, com tipo e mensagem válidos, e nenhum cliente lê', async () => {
  try {
    // The person writes her own row (the transaction is not kept, so the read below uses its own row)
    await as('authenticated', USER_A, async (q) => {
      await q.query(`insert into public.app_feedback (user_id, kind, message, version) values ($1, 'idea', 'Modo noturno', '1.2.3')`, [USER_A]);
    });
    // Each refusal is checked in its own transaction: one error aborts the rest of it
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query('select * from public.app_feedback'), /permission denied/);
    });
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`insert into public.app_feedback (user_id, kind, message) values ($1, 'idea', '')`, [USER_A]), /check constraint/);
    });
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`insert into public.app_feedback (user_id, kind, message) values ($1, 'elogio', 'Ótimo')`, [USER_A]), /check constraint/);
    });
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`insert into public.app_feedback (user_id, kind, message) values ($1, 'idea', $2)`, [USER_A, 'x'.repeat(1001)]), /check constraint/);
    });
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`insert into public.app_feedback (user_id, kind, message) values ($1, 'idea', 'oi')`, [USER_B]), /row-level security/);
    });
    await as('anon', null, async (q) => {
      await rejects(q.query(`insert into public.app_feedback (user_id, kind, message) values ($1, 'idea', 'oi')`, [USER_A]), /permission denied/);
    });
    await as('anon', null, async (q) => {
      await rejects(q.query('select * from public.app_feedback'), /permission denied/);
    });
    // The service role (the administrator's way in) reads what was sent
    await db.exec(`insert into public.app_feedback (user_id, kind, message) values ('${USER_A}', 'idea', 'Modo noturno')`);
    await as('service_role', null, async (q) => {
      const { rows } = await q.query<{ user_id: string; kind: string }>('select user_id, kind from public.app_feedback');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].user_id, USER_A);
      assert.equal(rows[0].kind, 'idea');
    });
  } finally {
    await db.exec('delete from public.app_feedback');
  }
});

test('INV-NOT-01: a caixa de avisos mostra à pessoa só as próprias linhas, e anônimo não lê nada', async () => {
  await db.exec(`insert into public.user_notifications (user_id, kind, payload) values ('${USER_A}', 'invite', '{"title":"Oi"}'), ('${USER_B}', 'invite', '{"title":"Tchau"}')`);
  try {
    const own = await as('authenticated', USER_A, (q) => q.query<{ user_id: string }>('select user_id from public.user_notifications'));
    assert.deepEqual(own.rows.map((row) => row.user_id), [USER_A]);
    await as('anon', null, async (q) => {
      await rejects(q.query('select * from public.user_notifications'), /permission denied/);
    });
    // Nobody writes a notice from the app: no insert, no change to the text
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`insert into public.user_notifications (user_id, kind) values ($1, 'invite')`, [USER_A]), /permission denied/);
    });
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`update public.user_notifications set kind = 'trocado' where user_id = $1`, [USER_A]), /permission denied/);
    });
  } finally {
    await db.exec('delete from public.user_notifications');
  }
});

test('INV-NOT-02: a pessoa marca como lida só a própria linha, mudando só read_at', async () => {
  await db.exec(`insert into public.user_notifications (user_id, kind, payload) values ('${USER_A}', 'invite', '{"title":"Oi"}'), ('${USER_B}', 'invite', '{"title":"Tchau"}')`);
  try {
    const marked = await as('authenticated', USER_A, (q) =>
      q.query(`update public.user_notifications set read_at = now() where user_id = $1 and read_at is null`, [USER_A])
    );
    assert.equal(marked.affectedRows, 1);
    // The other person's notice is out of reach: the policy filters it, nothing changes
    const other = await as('authenticated', USER_A, (q) =>
      q.query(`update public.user_notifications set read_at = now() where user_id = $1`, [USER_B])
    );
    assert.equal(other.affectedRows, 0);
    // The text of a notice is not the person's to change, even their own
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`update public.user_notifications set payload = '{"title":"Falso"}' where user_id = $1`, [USER_A]), /permission denied/);
    });
    const { rows } = await db.query<{ payload: { title: string }; read: boolean }>(
      `select payload, read_at is not null as read from public.user_notifications where user_id = '${USER_B}'`
    );
    assert.deepEqual(rows, [{ payload: { title: 'Tchau' }, read: false }]);
  } finally {
    await db.exec('delete from public.user_notifications');
  }
});

test('INV-NOT-03: só o servidor grava um aviso (notify_user), recusa aviso grande demais e apaga o que passou de 90 dias', async () => {
  await db.exec(`insert into public.user_notifications (user_id, kind, created_at) values ('${USER_A}', 'invite', now() - interval '100 days'), ('${USER_A}', 'invite', now() - interval '10 days')`);
  try {
    // A person cannot call the function (it is for the server only)
    await as('authenticated', USER_A, async (q) => {
      await rejects(q.query(`select public.notify_user($1, 'invite', '{}')`, [USER_A]), /permission denied/);
    });
    // The server writes; the call also drops what is older than 90 days for that person
    await as('service_role', null, async (q) => {
      await q.query(`select public.notify_user($1, 'invite', '{"title":"Novo"}')`, [USER_A]);
    });
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.user_notifications where user_id = '${USER_A}'`);
    assert.equal(rows[0].n, 2, 'a de 10 dias e a nova ficam; a de 100 dias sai');
    // Kinds with odd characters and payloads above 2 KB are refused by the table itself
    await as('service_role', null, async (q) => {
      await rejects(q.query(`select public.notify_user($1, 'Convite!', '{}')`, [USER_A]), /check constraint/);
    });
    await as('service_role', null, async (q) => {
      await rejects(q.query(`select public.notify_user($1, 'invite', $2::jsonb)`, [USER_A, JSON.stringify({ title: 'x'.repeat(2100) })]), /check constraint/);
    });
  } finally {
    await db.exec('delete from public.user_notifications');
  }
});

// ------------------------------------------------------------------ playlists compartilhadas (0008)

const USER_C = '00000000-0000-0000-0000-00000000000c';
const PL = '20000000-0000-0000-0000-000000000001';

/** Like `as`, but keeps what was written: the invitation flow spans several people. */
async function act<T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) {
  await db.exec('begin');
  try {
    await db.exec('set local role authenticated');
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user]);
    const result = await db.query<T>(sql, params);
    await db.exec('commit');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}

/** Refused with the given SQLSTATE (the app tells the cases apart by it). */
async function refused(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: Error & { code?: string }) => error.code === code);
}

async function colab(fn: () => Promise<void>) {
  await db.exec(`insert into auth.users values ('${USER_C}') on conflict do nothing`);
  try {
    await fn();
  } finally {
    await db.exec(`
      delete from public.shared_playlists;
      delete from public.shared_invite_usage;
      delete from public.user_notifications;
    `);
  }
}

const newShared = (owner: string, id = PL, name = 'Treino') =>
  act(owner, `insert into public.shared_playlists (id, owner_id, name) values ($1, $2, $3)`, [id, owner, name]);
const addTrack = (user: string, id: string, position = 1, playlist = PL) =>
  act(user, `insert into public.shared_playlist_tracks (playlist_id, track_id, track, position) values ($1, $2, $3, $4)`, [
    playlist,
    id,
    track(id),
    position
  ]);
const invite = (owner: string, guest: string, playlist = PL) => act(owner, `select public.invite_to_playlist($1, $2)`, [playlist, guest]);
const respond = async (guest: string, accept: boolean, playlist = PL) =>
  (await act<{ r: string }>(guest, `select public.respond_to_invite($1, $2) as r`, [playlist, accept])).rows[0].r;
const seen = async (user: string) => ({
  lists: (await act(user, 'select 1 from public.shared_playlists')).rows.length,
  tracks: (await act(user, 'select 1 from public.shared_playlist_tracks')).rows.length
});
const stateOf = async (playlist = PL) =>
  (await db.query<{ status: string; guest_id: string | null }>(`select status, guest_id from public.shared_playlists where id = $1`, [playlist])).rows[0];
type Notice = { user_id: string; kind: string; payload: Record<string, unknown> };
const notices = async () =>
  (await db.query<Notice>(`select user_id, kind, payload from public.user_notifications order by created_at, kind`)).rows;
const age = (days: number) => db.exec(`update public.shared_playlists set invited_at = now() - interval '${days} days' where status = 'pending'`);
/** `n` lists of `owner` already active with `guest` (written by the database owner, as a shortcut to the limit). */
const seedActive = (owner: string, guest: string, n: number) =>
  db.exec(`insert into public.shared_playlists (owner_id, guest_id, status, name)
           select '${owner}', '${guest}', 'active', 'p' || g from generate_series(1, ${n}) g`);

test('COLAB-1 AC1 INV-COLAB-01: só a dona e a convidada ativa leem a lista e as faixas; pendente e terceiro não leem', () =>
  colab(async () => {
    await newShared(USER_A);
    await addTrack(USER_A, '1');
    assert.deepEqual(await seen(USER_A), { lists: 1, tracks: 1 });
    assert.deepEqual(await seen(USER_B), { lists: 0, tracks: 0 });
    await invite(USER_A, USER_B);
    assert.deepEqual(await seen(USER_B), { lists: 0, tracks: 0 }, 'pendente não lê');
    await rejects(addTrack(USER_B, '2'), /row-level security/);
    assert.equal(await respond(USER_B, true), 'accepted');
    assert.deepEqual(await seen(USER_B), { lists: 1, tracks: 1 });
    assert.deepEqual(await seen(USER_C), { lists: 0, tracks: 0 });
    await rejects(addTrack(USER_C, '3'), /row-level security/);
    assert.equal((await act(USER_C, `delete from public.shared_playlist_tracks`)).affectedRows, 0);
    await as('anon', null, async (q) => {
      await rejects(q.query('select * from public.shared_playlists'), /permission denied/);
    });
    await as('anon', null, async (q) => {
      await rejects(q.query('select * from public.shared_playlist_tracks'), /permission denied/);
    });
  }));

test('COLAB-1 AC2 INV-COLAB-01: o convite só muda por funções; nenhum cliente grava convite, estado ou aviso direto', () =>
  colab(async () => {
    await newShared(USER_A);
    for (const sql of [
      `insert into public.shared_playlists (owner_id, guest_id, status, name) values ('${USER_A}', '${USER_B}', 'active', 'x')`,
      `update public.shared_playlists set guest_id = '${USER_B}'`,
      `update public.shared_playlists set status = 'active'`,
      `update public.shared_playlists set owner_id = '${USER_B}'`,
      `update public.shared_playlists set invited_at = now()`,
      `delete from public.shared_playlists`,
      `insert into public.user_notifications (user_id, kind) values ('${USER_B}', 'colab_invite')`,
      `select * from public.shared_invite_usage`,
      `select public.colab_notify('${USER_B}', '${USER_A}', 'colab_invite', '${PL}', 'x')`,
      `select public.colab_expire('${USER_A}')`
    ]) {
      await rejects(act(USER_A, sql), /permission denied/);
    }
    await rejects(
      act(USER_B, `insert into public.shared_playlists (owner_id, name) values ($1, 'x')`, [USER_A]),
      /row-level security/
    );
    for (const call of [
      `invite_to_playlist('${PL}', '${USER_B}')`,
      `respond_to_invite('${PL}', true)`,
      `cancel_invite('${PL}')`,
      `remove_guest('${PL}')`,
      `leave_playlist('${PL}')`,
      `delete_shared_playlist('${PL}')`,
      `pending_invites()`
    ]) {
      await as('anon', null, async (q) => {
        await rejects(q.query(`select public.${call}`), /permission denied/);
      });
    }
    // Only the right person gets through each function
    await refused(invite(USER_B, USER_C), 'CL004');
    await refused(invite(USER_A, USER_A), 'CL005');
    await refused(invite(USER_A, '00000000-0000-0000-0000-0000000000ff'), 'CL005');
    await invite(USER_A, USER_B);
    await refused(invite(USER_A, USER_C), 'CL003');
    await refused(respond(USER_C, true), 'CL004');
    await refused(respond(USER_A, true), 'CL004');
    await refused(act(USER_B, `select public.cancel_invite($1)`, [PL]), 'CL004');
    await refused(act(USER_A, `select public.remove_guest($1)`, [PL]), 'CL004');
    await refused(act(USER_B, `select public.leave_playlist($1)`, [PL]), 'CL004');
    await refused(act(USER_B, `select public.delete_shared_playlist($1)`, [PL]), 'CL004');
    await respond(USER_B, true);
    await refused(act(USER_B, `select public.remove_guest($1)`, [PL]), 'CL004');
    await refused(act(USER_A, `select public.leave_playlist($1)`, [PL]), 'CL004');
    assert.deepEqual(await stateOf(), { status: 'active', guest_id: USER_B });
  }));

test('COLAB-1 AC3 INV-COLAB-01: o limite de 10 (ativas mais convites pendentes da dona) recusa convite e aceite com CL001', () =>
  colab(async () => {
    await seedActive(USER_A, USER_C, 9);
    await newShared(USER_A);
    await invite(USER_A, USER_B); // the 10th, pending: it counts
    const other = '20000000-0000-0000-0000-000000000002';
    await newShared(USER_A, other);
    await refused(invite(USER_A, USER_B, other), 'CL001');
    // What she has as a guest counts too
    await db.exec(`delete from public.shared_playlists; delete from public.shared_invite_usage`);
    await seedActive(USER_C, USER_A, 10);
    await newShared(USER_A);
    await refused(invite(USER_A, USER_B), 'CL001');
    // The guest's own limit is checked when she accepts, not when she is invited
    await db.exec(`delete from public.shared_playlists; delete from public.shared_invite_usage`);
    await seedActive(USER_C, USER_B, 10);
    await newShared(USER_A);
    await invite(USER_A, USER_B);
    await refused(respond(USER_B, true), 'CL001');
    assert.equal((await stateOf()).status, 'pending');
    await db.exec(`delete from public.shared_playlists where id in (select id from public.shared_playlists where owner_id = '${USER_C}' limit 1)`);
    assert.equal(await respond(USER_B, true), 'accepted');
  }));

test('COLAB-1 AC4: o 11º convite do dia é recusado com CL002, e cancelar não devolve a vaga', () =>
  colab(async () => {
    await newShared(USER_A);
    for (let i = 0; i < 10; i += 1) {
      await invite(USER_A, USER_B);
      await act(USER_A, `select public.cancel_invite($1)`, [PL]);
    }
    await refused(invite(USER_A, USER_B), 'CL002');
    assert.equal((await stateOf()).status, 'solo');
    await db.exec(`update public.shared_invite_usage set day = day - 1`);
    await invite(USER_A, USER_B);
  }));

test('COLAB-1 AC5: convite com mais de 30 dias, consultado ou respondido por qualquer das duas, é desfeito e avisa a dona uma vez', () =>
  colab(async () => {
    const expired = async () => (await notices()).filter((n) => n.kind === 'colab_expired');
    await newShared(USER_A);
    await addTrack(USER_A, '1');
    for (const consult of [
      () => respond(USER_B, true).then((r) => assert.equal(r, 'expired')),
      () => act(USER_B, 'select * from public.pending_invites()').then((r) => assert.equal(r.rows.length, 0)),
      () => act(USER_A, 'select * from public.pending_invites()').then((r) => assert.equal(r.rows.length, 0)),
      () => act<{ r: string }>(USER_A, 'select public.cancel_invite($1) as r', [PL]).then((r) => assert.equal(r.rows[0].r, 'expired'))
    ]) {
      await db.exec('delete from public.user_notifications');
      await invite(USER_A, USER_B);
      await age(29);
      assert.equal((await act(USER_B, 'select * from public.pending_invites()')).rows.length, 1, '29 dias ainda vale');
      await age(31);
      await consult();
      await act(USER_A, 'select * from public.pending_invites()');
      await act(USER_B, 'select * from public.pending_invites()');
      assert.deepEqual(await stateOf(), { status: 'solo', guest_id: null });
      assert.deepEqual((await expired()).map((n) => n.user_id), [USER_A]);
    }
    assert.deepEqual(await seen(USER_A), { lists: 1, tracks: 1 }, 'a dona fica com a lista e as faixas');
  }));

test('COLAB-1 AC6 INV-COLAB-06: cada mudança do vínculo avisa a outra pessoa, com título, texto e ids, sem e-mail', () =>
  colab(async () => {
    const run = async (action: () => Promise<unknown>, to: string, actor: string, kind: string) => {
      await db.exec('delete from public.user_notifications');
      await action();
      const rows = await notices();
      assert.deepEqual(rows.map((n) => [n.user_id, n.kind]), [[to, kind]]);
      const { payload } = rows[0];
      assert.equal(payload.playlistId, PL);
      assert.equal(payload.actorId, actor);
      assert.equal(payload.playlistName, 'Treino');
      assert.equal(payload.trackCount, 1);
      assert.ok(String(payload.title).length > 0 && String(payload.body).includes('Treino'));
      assert.match(String(payload.body), /Alguém/);
      assert.doesNotMatch(JSON.stringify(payload), /@/);
    };
    await newShared(USER_A);
    await addTrack(USER_A, '1');
    await run(() => invite(USER_A, USER_B), USER_B, USER_A, 'colab_invite');
    await run(() => respond(USER_B, false), USER_A, USER_B, 'colab_declined');
    await invite(USER_A, USER_B);
    await run(() => act(USER_A, 'select public.cancel_invite($1)', [PL]), USER_B, USER_A, 'colab_cancelled');
    await invite(USER_A, USER_B);
    await age(31);
    await run(() => act(USER_A, 'select * from public.pending_invites()'), USER_A, USER_B, 'colab_expired');
    await invite(USER_A, USER_B);
    await run(() => respond(USER_B, true), USER_A, USER_B, 'colab_accepted');
    await run(() => act(USER_A, 'select public.remove_guest($1)', [PL]), USER_B, USER_A, 'colab_removed');
    await invite(USER_A, USER_B);
    await respond(USER_B, true);
    await run(() => act(USER_B, 'select public.leave_playlist($1)', [PL]), USER_A, USER_B, 'colab_left');
    await invite(USER_A, USER_B);
    await respond(USER_B, true);
    await run(() => act(USER_A, 'select public.delete_shared_playlist($1)', [PL]), USER_B, USER_A, 'colab_deleted');
    assert.equal((await db.query('select 1 from public.shared_playlists')).rows.length, 0);
    assert.equal((await db.query('select 1 from public.shared_playlist_tracks')).rows.length, 0);
  }));

test('COLAB-1 AC6: o nome de quem agiu vem de colab_actor_name, que a 0009 substitui, e reaplicar a 0008 não desfaz a troca', () =>
  colab(async () => {
    await db.exec(`create or replace function public.colab_actor_name(p_user uuid) returns text language sql stable as $$ select 'Ana' $$`);
    try {
      await db.exec(readFileSync('supabase/migrations/0008_shared_playlists.sql', 'utf8'));
      await newShared(USER_A);
      await invite(USER_A, USER_B);
      assert.match(String((await notices())[0].payload.body), /^Ana /);
      const pending = await act<{ owner_name: string; guest_name: string; name: string; track_count: number }>(USER_B, 'select * from public.pending_invites()');
      assert.equal(pending.rows[0].owner_name, 'Ana');
      assert.equal(pending.rows[0].name, 'Treino');
      assert.equal(pending.rows[0].track_count, 0);
    } finally {
      await db.exec(`create or replace function public.colab_actor_name(p_user uuid) returns text language sql stable as $$ select 'Alguém'::text $$`);
    }
  }));

test('COLAB-1 AC7 INV-COLAB-07: as duas inserem, movem e apagam; added_by é quem grava; só a dona renomeia e exclui', () =>
  colab(async () => {
    await newShared(USER_A);
    await invite(USER_A, USER_B);
    await respond(USER_B, true);
    await addTrack(USER_A, '1', 1);
    await act(USER_B, `insert into public.shared_playlist_tracks (playlist_id, track_id, track, position, added_by) values ($1, '2', $2, 2, $3)`, [PL, track('2'), USER_A]);
    const by = await db.query<{ track_id: string; added_by: string }>('select track_id, added_by from public.shared_playlist_tracks order by track_id');
    assert.deepEqual(by.rows.map((r) => r.added_by), [USER_A, USER_B]);
    await rejects(act(USER_B, `update public.shared_playlist_tracks set added_by = $1`, [USER_A]), /permission denied/);
    assert.equal((await act(USER_B, `update public.shared_playlist_tracks set position = 0.5 where track_id = '1'`)).affectedRows, 1);
    assert.equal((await act(USER_A, `update public.shared_playlist_tracks set position = 0.25 where track_id = '2'`)).affectedRows, 1);
    await rejects(act(USER_A, `update public.shared_playlist_tracks set position = 'NaN'`), /check/);
    assert.equal((await act(USER_B, `delete from public.shared_playlist_tracks where track_id = '1'`)).affectedRows, 1);
    assert.equal((await act(USER_B, `update public.shared_playlists set name = 'Outra'`)).affectedRows, 0);
    assert.equal((await act(USER_A, `update public.shared_playlists set name = 'Corrida'`)).affectedRows, 1);
  }));

test('COLAB-1 AC7 INV-COLAB-07: 500 faixas por playlist; reenviar faixa já presente numa lista cheia não é erro', () =>
  colab(async () => {
    await newShared(USER_A);
    await db.exec(`insert into public.shared_playlist_tracks (playlist_id, track_id, track, position)
                   select '${PL}', g::text, json_build_object('id', g::text)::jsonb, g from generate_series(1, 500) g`);
    await refused(addTrack(USER_A, 'x', 501), 'P0001');
    const again = await act(USER_A, `insert into public.shared_playlist_tracks (playlist_id, track_id, track, position)
                                     values ($1, '1', $2, 1) on conflict do nothing`, [PL, track('1')]);
    assert.equal(again.affectedRows, 0);
  }));

test('COLAB-1 AC7: cada pessoa cria no máximo 100 listas compartilhadas (o teto das playlists pessoais)', () =>
  colab(async () => {
    await db.exec(`insert into public.shared_playlists (owner_id, name) select '${USER_A}', 'p' || g from generate_series(1, 100) g`);
    await refused(newShared(USER_A), 'P0001');
    await newShared(USER_B);
  }));

test('COLAB-1 AC1: conta apagada: a convidada sai e a lista volta à dona; a dona apagada leva a lista', () =>
  colab(async () => {
    const gone = '00000000-0000-0000-0000-0000000000dd';
    await db.exec(`insert into auth.users values ('${gone}')`);
    await newShared(USER_A);
    await invite(USER_A, gone);
    await respond(gone, true);
    await addTrack(gone, '1');
    await db.exec(`delete from auth.users where id = '${gone}'`);
    assert.deepEqual(await stateOf(), { status: 'solo', guest_id: null });
    assert.equal((await db.query<{ added_by: string | null }>('select added_by from public.shared_playlist_tracks')).rows[0].added_by, null);

    await db.exec(`insert into auth.users values ('${gone}')`);
    const theirs = '20000000-0000-0000-0000-000000000003';
    await newShared(gone, theirs);
    await db.exec(`delete from auth.users where id = '${gone}'`);
    assert.equal(await stateOf(theirs), undefined);
  }));

test('COLAB-1 S-1/R-1 INV-COLAB-06: nome com enchimento de espaços (ou mais de 60 caracteres) é recusado ao criar e ao renomear', () =>
  colab(async () => {
    const padded = `a${' '.repeat(5000)}`;
    for (const name of [padded, ' '.repeat(5000) + 'a', 'a'.repeat(61), `${'a'.repeat(60)} `, '   ']) {
      await rejects(newShared(USER_A, PL, name), /check/);
    }
    await newShared(USER_A, PL, 'a'.repeat(60));
    await rejects(act(USER_A, `update public.shared_playlists set name = $1`, [padded]), /check/);
    await rejects(act(USER_A, `update public.shared_playlists set name = $1`, ['a'.repeat(61)]), /check/);
  }));

test('COLAB-1 S-1/R-1 INV-COLAB-06: com nome de 60 emojis dá para recusar, sair, expirar, cancelar, remover e excluir', () =>
  colab(async () => {
    await newShared(USER_A, PL, '😀'.repeat(60));
    await invite(USER_A, USER_B);
    assert.equal(await respond(USER_B, false), 'declined');
    await invite(USER_A, USER_B);
    await respond(USER_B, true);
    await act(USER_B, 'select public.leave_playlist($1)', [PL]);
    await invite(USER_A, USER_B);
    await age(31);
    await act(USER_B, 'select * from public.pending_invites()');
    assert.deepEqual(await stateOf(), { status: 'solo', guest_id: null });
    await invite(USER_A, USER_B);
    await act(USER_A, 'select public.cancel_invite($1)', [PL]);
    await invite(USER_A, USER_B);
    await respond(USER_B, true);
    await act(USER_A, 'select public.remove_guest($1)', [PL]);
    await invite(USER_A, USER_B);
    await act(USER_A, 'select public.delete_shared_playlist($1)', [PL]);
    assert.equal(await stateOf(), undefined);
  }));

test('COLAB-1 S-1/R-1 INV-COLAB-06: o texto do aviso é sempre limitado, mesmo com nome de pessoa ou de lista enorme', () =>
  colab(async () => {
    await db.exec(`create or replace function public.colab_actor_name(p_user uuid) returns text language sql stable as $$ select repeat('😀', 3000) $$`);
    try {
      await db.query(`select public.colab_notify($1, $2, 'colab_expired', $3, repeat('😀', 3000))`, [USER_A, USER_B, PL]);
      const { payload } = (await notices())[0];
      assert.equal([...String(payload.actorName)].length, 40);
      assert.equal([...String(payload.playlistName)].length, 60);
      assert.ok([...String(payload.body)].length <= 200);
    } finally {
      await db.exec(`create or replace function public.colab_actor_name(p_user uuid) returns text language sql stable as $$ select 'Alguém'::text $$`);
    }
  }));

test('COLAB-1 INV-COLAB-07: a faixa precisa ser um objeto com id não nulo igual ao track_id', () =>
  colab(async () => {
    await newShared(USER_A);
    for (const value of ['{}', '{"id":null}', '{"title":"x"}', '[]', '[{"id":"1"}]', '"1"', '1', 'null', '{"id":"2"}']) {
      await rejects(
        act(USER_A, `insert into public.shared_playlist_tracks (playlist_id, track_id, track, position) values ($1, '1', $2::jsonb, 1)`, [PL, value]),
        /check/
      );
    }
    await addTrack(USER_A, '1');
  }));

test('COLAB-1 AC2 INV-NOT-02: a 0008 tira de authenticated o que o grant padrão do Supabase dá nos avisos', async () => {
  // Supabase grants everything on new public tables to authenticated; 0007 only revoked from anon
  await db.exec('grant all on public.user_notifications to authenticated');
  await db.exec(readFileSync('supabase/migrations/0008_shared_playlists.sql', 'utf8'));
  await db.exec(`insert into public.user_notifications (user_id, kind, payload) values ('${USER_A}', 'colab_invite', '{"title":"Oi"}')`);
  try {
    for (const sql of [
      `update public.user_notifications set payload = '{"title":"Falso"}'`,
      `update public.user_notifications set kind = 'trocado'`,
      `delete from public.user_notifications`,
      `insert into public.user_notifications (user_id, kind) values ('${USER_A}', 'colab_invite')`,
      `truncate public.user_notifications`
    ]) {
      await rejects(as('authenticated', USER_A, (q) => q.query(sql)), /permission denied/);
    }
    const read = await as('authenticated', USER_A, (q) => q.query('update public.user_notifications set read_at = now()'));
    assert.equal(read.affectedRows, 1);
    assert.equal((await as('authenticated', USER_A, (q) => q.query('select 1 from public.user_notifications'))).rows.length, 1);
  } finally {
    await db.exec('delete from public.user_notifications');
  }
});

// ------------------------------------------------------------------ perfis (0009)

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const AVATAR = '/avatars/open-peeps/peep-01.svg';
/** The COLAB-1 tests above swap colab_actor_name for stand-ins in the shared database: put the 0009's back. */
const applyProfiles = () => db.exec(readFileSync('supabase/migrations/0009_profiles.sql', 'utf8'));

const newProfile = (user: string, name: string, photo: string | null = null) =>
  act(user, `insert into public.profiles (user_id, display_name, photo) values ($1, $2, $3)`, [user, name, photo]);

async function profiles(fn: () => Promise<void>) {
  try {
    await fn();
  } finally {
    await db.exec('delete from public.profiles');
  }
}

type Profile = { user_id: string; display_name: string; code: string; photo: string | null };
const profileOf = async (user: string) =>
  (await db.query<Profile>(`select user_id, display_name, code, photo from public.profiles where user_id = $1`, [user])).rows[0];

test('COLAB-2 AC7 INV-PROF-01: logados leem só nome, código e foto; só a própria pessoa grava; anônimo não lê', () =>
  profiles(async () => {
    await newProfile(USER_A, 'Ana', AVATAR);
    const read = await as('authenticated', USER_B, (q) => q.query<Profile>('select user_id, display_name, code, photo from public.profiles'));
    assert.equal(read.rows.length, 1);
    await rejects(as('authenticated', USER_B, (q) => q.query('select created_at from public.profiles')), /permission denied/);
    await rejects(as('authenticated', USER_B, (q) => q.query('select * from public.profiles')), /permission denied/);
    await rejects(as('anon', null, (q) => q.query('select display_name from public.profiles')), /permission denied/);

    await act(USER_B, `update public.profiles set display_name = 'Falso' where user_id = $1`, [USER_A]);
    assert.equal((await profileOf(USER_A)).display_name, 'Ana');
    await rejects(
      as('authenticated', USER_B, (q) => q.query(`insert into public.profiles (user_id, display_name) values ($1, 'Falso')`, [USER_C])),
      /row-level security/
    );
    await rejects(as('authenticated', USER_A, (q) => q.query('delete from public.profiles')), /permission denied/);
    await rejects(
      as('authenticated', USER_A, (q) => q.query('update public.profiles set user_id = $1', [USER_B])),
      /permission denied/
    );
  }));

test('COLAB-2 AC2 INV-PROF-02: o código de 4 dígitos é gerado pelo banco e o cliente não o escolhe nem muda', () =>
  profiles(async () => {
    await newProfile(USER_A, 'Ana');
    const { code } = await profileOf(USER_A);
    assert.match(code, /^[0-9]{4}$/);
    await rejects(as('authenticated', USER_A, (q) => q.query(`update public.profiles set code = '0000'`)), /permission denied/);
    await rejects(
      as('authenticated', USER_B, (q) => q.query(`insert into public.profiles (user_id, display_name, code) values ($1, 'B', '0000')`, [USER_B])),
      /permission denied/
    );
    await act(USER_A, `update public.profiles set display_name = 'Ana Maria'`);
    assert.equal((await profileOf(USER_A)).code, code);

    // Even with a grant given back by mistake, the database keeps its own code
    await db.exec('begin');
    try {
      await db.exec('grant insert (code), update (code) on public.profiles to authenticated');
      await db.exec('set local role authenticated');
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [USER_A]);
      await db.query(`update public.profiles set code = $1`, [code === '1234' ? '4321' : '1234']);
      await db.exec('reset role');
      assert.equal((await profileOf(USER_A)).code, code);
    } finally {
      await db.exec('rollback');
    }

    const codes = new Set<string>();
    for (let i = 0; i < 20; i++) {
      await db.exec('delete from public.profiles');
      await newProfile(USER_A, 'Ana');
      codes.add((await profileOf(USER_A)).code);
    }
    assert.ok(codes.size > 5, 'o código é sorteado, não fixo');
  }));

test('COLAB-2 AC1: o nome vai de 1 a 40 caracteres contando os espaços, sem caracteres de controle', () =>
  profiles(async () => {
    for (const bad of ['', '   ', 'a'.repeat(41), `a${' '.repeat(40)}`, `${' '.repeat(3000)}a`, 'a\nb', '\t', null]) {
      await rejects(newProfile(USER_A, bad as string), /check constraint|not-null/);
    }
    await newProfile(USER_A, '😀'.repeat(40));
    await newProfile(USER_B, 'B');
  }));

test('COLAB-2 AC1 R-5 INV-PROF-01: o banco recusa nome com caractere invisível ou de direção e aceita acentos e emojis', () =>
  profiles(async () => {
    const hidden = [
      0x00ad, 0x034f, 0x061c, 0x115f, 0x1160, 0x180e, 0x200b, 0x200c, 0x200e, 0x200f, 0x202a, 0x202e, 0x2060, 0x2064,
      0x2066, 0x2069, 0x2800, 0x3164, 0xfeff, 0xffa0, 0xe0041
    ].map((code) => `Bru${String.fromCodePoint(code)}no`);
    const joiners = ['Bru\u200Dno', 'Jo\u200Dão', '\u200DAna', 'Ana\u200D', '👨\u200D\u200D👩', '👨 \u200D👩', '\u200D'];
    for (const bad of [...hidden, ...joiners, '\uFE0F', '\u0301', '\u00A0\u2003', '\uFE0F \u0301']) {
      await rejects(newProfile(USER_A, bad), /check constraint/);
    }
    for (const good of ['João Ávila', 'Jose\u0301', '👨‍👩‍👧', '🏳️‍🌈', '👩🏽‍⚕️', '❤️', '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}', 'क्\u200Dष', '김민지']) {
      await db.exec('delete from public.profiles');
      await newProfile(USER_A, good);
      assert.equal((await profileOf(USER_A)).display_name, good);
    }
  }));

test('COLAB-2 AC3 INV-PROF-03: a foto é um avatar local ou um JPEG embutido e limitado; URL, SVG enviado e texto grande são recusados', () =>
  profiles(async () => {
    for (const bad of [
      'https://exemplo.test/foto.jpg',
      '//exemplo.test/foto.jpg',
      'javascript:alert(1)',
      '/avatars/open-peeps/../../icon.svg',
      '/avatars/outra/peep-01.svg',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:image/png;base64,iVBORw0KGgo=',
      'data:image/jpeg;base64,PHN2Zz4=',
      'data:image/jpeg;base64,/9j/<svg>',
      `data:image/jpeg;base64,/9j/${'A'.repeat(200000)}`,
      ''
    ]) {
      await rejects(newProfile(USER_A, 'Ana', bad), /check constraint/);
    }
    await newProfile(USER_A, 'Ana', PHOTO);
    await act(USER_A, `update public.profiles set photo = $1`, [AVATAR]);
    await act(USER_A, `update public.profiles set photo = $1`, [`data:image/jpeg;base64,/9j/${'A'.repeat(150000)}`]);
    await act(USER_A, `update public.profiles set photo = null`);
  }));

test('COLAB-2 INV-COLAB-06: os avisos passam a levar o nome do perfil (sem e-mail); sem perfil, "Alguém"', () =>
  colab(() =>
    profiles(async () => {
      await applyProfiles();
      await newShared(USER_A);
      await invite(USER_A, USER_B);
      assert.match(String((await notices())[0].payload.body), /^Alguém /);
      await respond(USER_B, false);
      await db.exec('delete from public.user_notifications');
      await newProfile(USER_A, '  Ana  ');
      await invite(USER_A, USER_B);
      const [notice] = await notices();
      assert.match(String(notice.payload.body), /^Ana convidou/);
      assert.equal(notice.payload.actorName, 'Ana');
      assert.doesNotMatch(JSON.stringify(notice.payload), /@/);
    })
  ));

test('COLAB-2: ninguém chama colab_actor_name pela API, e o perfil é apagado junto com a conta', () =>
  profiles(async () => {
    await applyProfiles();
    for (const role of ['anon', 'authenticated'] as const) {
      await rejects(as(role, USER_A, (q) => q.query('select public.colab_actor_name($1)', [USER_A])), /permission denied/);
    }
    const config = await db.query<{ proconfig: string[] }>(`select proconfig from pg_proc where proname = 'colab_actor_name'`);
    assert.ok(config.rows[0].proconfig.some((item) => item.startsWith('search_path=')));
    await db.exec(`insert into auth.users values ('00000000-0000-0000-0000-0000000000dd')`);
    await newProfile('00000000-0000-0000-0000-0000000000dd', 'Dora');
    await db.exec(`delete from auth.users where id = '00000000-0000-0000-0000-0000000000dd'`);
    assert.equal(await profileOf('00000000-0000-0000-0000-0000000000dd'), undefined);
  }));

test('COLAB-2: 0007+0008+0009 num bloco só, duas vezes, com os grants padrão do Supabase: sem sobra de permissão', async () => {
  const fresh = new PGlite();
  try {
    await fresh.exec(SUPABASE_STUBS);
    await fresh.exec(`
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    `);
    const files = readdirSync('supabase/migrations').filter((name) => name.endsWith('.sql')).sort();
    const sql = (name: string) => readFileSync(`supabase/migrations/${name}`, 'utf8');
    for (const file of files.filter((name) => name < '0007')) await fresh.exec(sql(file));
    const block = files.filter((name) => name >= '0007').map(sql).join('\n');
    assert.match(block, /public\.profiles/);
    await fresh.exec(block);
    await fresh.exec(block);

    const can = async (query: string) => (await fresh.query<{ ok: boolean }>(`select ${query} as ok`)).rows[0].ok;
    for (const role of ['anon', 'authenticated']) {
      for (const privilege of ['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) {
        assert.equal(await can(`has_table_privilege('${role}', 'public.profiles', '${privilege}')`), false, `${role} ${privilege}`);
      }
      assert.equal(await can(`has_function_privilege('${role}', 'public.colab_actor_name(uuid)', 'EXECUTE')`), false, role);
      assert.equal(await can(`has_function_privilege('${role}', 'public.profile_before_write()', 'EXECUTE')`), false, role);
    }
    for (const privilege of ['SELECT', 'INSERT', 'UPDATE']) {
      assert.equal(await can(`has_any_column_privilege('anon', 'public.profiles', '${privilege}')`), false, `anon ${privilege}`);
    }
    for (const column of ['code', 'created_at', 'updated_at']) {
      assert.equal(await can(`has_column_privilege('authenticated', 'public.profiles', '${column}', 'UPDATE')`), false, column);
      assert.equal(await can(`has_column_privilege('authenticated', 'public.profiles', '${column}', 'INSERT')`), false, column);
    }
    assert.equal(await can(`has_column_privilege('authenticated', 'public.profiles', 'created_at', 'SELECT')`), false);
  } finally {
    await fresh.close();
  }
});

// ------------------------------------------------------------------ liberação (0010)

test('COLAB-5 AC2 INV-COLAB-10: quem sai perde o acesso, e as faixas que adicionou ficam com a dona', () =>
  colab(async () => {
    await newShared(USER_A);
    await invite(USER_A, USER_B);
    await respond(USER_B, true);
    await addTrack(USER_B, 'dela');
    await act(USER_B, 'select public.leave_playlist($1)', [PL]);
    assert.deepEqual(await seen(USER_B), { lists: 0, tracks: 0 });
    assert.deepEqual(await seen(USER_A), { lists: 1, tracks: 1 });
    await refused(addTrack(USER_B, 'outra', 2), '42501');
  }));

test('COLAB-5 AC4 INV-COLAB-11: cada conta recebe o aviso de liberação uma única vez, mesmo reaplicando a 0010', async () => {
  const sql = readFileSync('supabase/migrations/0010_shared_playlists_release.sql', 'utf8');
  const received = async () =>
    (
      await db.query<{ user_id: string; n: number; title: string; body: string }>(
        `select user_id, count(*)::int as n, min(payload ->> 'title') as title, min(payload ->> 'body') as body
           from public.user_notifications where kind = 'colab_release' group by user_id order by user_id`
      )
    ).rows;
  const late = '00000000-0000-0000-0000-0000000000ee';
  try {
    await db.exec('delete from public.colab_release_notices');
    const accounts = (await db.query<{ n: number }>('select count(*)::int as n from auth.users')).rows[0].n;
    await db.exec(sql);
    await db.exec(sql);
    const first = await received();
    assert.equal(first.length, accounts);
    assert.ok(first.every((row) => row.n === 1));
    assert.match(first[0].body, /nome e foto/);
    assert.equal(first[0].title, 'Playlists colaborativas');

    // The box drops notices after 90 days: that does not make the account due again
    await db.exec(`delete from public.user_notifications`);
    await db.exec(sql);
    assert.deepEqual(await received(), []);

    // An account that never got it (created after the first run) gets it, and only it
    await db.exec(`insert into auth.users values ('${late}')`);
    await db.exec(sql);
    await db.exec(sql);
    assert.deepEqual((await received()).map((row) => [row.user_id, row.n]), [[late, 1]]);

    for (const role of ['anon', 'authenticated'] as const) {
      await rejects(as(role, role === 'anon' ? null : USER_A, (q) => q.query('select * from public.colab_release_notices')), /permission denied/);
    }
  } finally {
    await db.exec(`delete from auth.users where id = '${late}'; delete from public.user_notifications; delete from public.colab_release_notices`);
  }
});
