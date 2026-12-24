-- Playlists compartilhadas com uma pessoa a mais (COLAB-1, INV-COLAB-01, 06 e 07).
--
-- Como aplicar: Supabase > SQL Editor > cole este arquivo inteiro e execute (depois das migrações 0001 a 0007).
-- Pode ser executado de novo sem efeito. Enquanto não for aplicada, o app segue como antes.
--
-- Como funciona:
--   * A lista compartilhada fica em tabelas separadas das pessoais. Estados: 'solo' (só da dona), 'pending'
--     (convite enviado) e 'active' (as duas). Recusar, cancelar, expirar, remover ou sair volta para 'solo'.
--   * O app cria a lista (solo), renomeia e mexe nas faixas direto, sob RLS. Convidado e estado só mudam pelas
--     funções abaixo, que também gravam os avisos (notify_user, 0007).
--   * Erros das funções (SQLSTATE): CL001 limite de 10 colaborativas; CL002 limite de 10 convites no dia;
--     CL003 a lista já tem convite ou convidada; CL004 lista ou convite não encontrado para quem chama;
--     CL005 pessoa convidada inválida. P0001: 500 faixas por lista ou 100 listas compartilhadas por pessoa.

-- ------------------------------------------------------------------ tabelas
create table if not exists public.shared_playlists (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  guest_id   uuid references auth.users (id) on delete set null,
  status     text not null default 'solo' check (status in ('solo', 'pending', 'active')),
  -- O limite vale para o texto bruto (com os espaços): o nome vai para o aviso, que tem teto de 2 KB (INV-COLAB-06)
  name       text not null check (char_length(name) <= 60 and char_length(btrim(name)) >= 1),
  invited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (guest_id is distinct from owner_id),
  check ((status = 'solo') = (guest_id is null)),
  check (status <> 'pending' or invited_at is not null)
);
create index if not exists shared_playlists_owner_idx on public.shared_playlists (owner_id);
create index if not exists shared_playlists_guest_idx on public.shared_playlists (guest_id);

create table if not exists public.shared_playlist_tracks (
  playlist_id uuid not null references public.shared_playlists (id) on delete cascade,
  track_id    text not null check (char_length(track_id) between 1 and 64),
  -- "is not distinct from": sem id (ou id null) a comparação com "=" daria NULL, que o check aceita
  track       jsonb not null check (pg_column_size(track) <= 8192 and jsonb_typeof(track) = 'object'
                                    and (track ->> 'id') is not distinct from track_id),
  -- Fracionária; a ordem desempata por added_at e track_id. O `<` também recusa NaN
  position    double precision not null check (position > '-Infinity' and position < 'Infinity'),
  added_by    uuid references auth.users (id) on delete set null,
  added_at    timestamptz not null default now(),
  primary key (playlist_id, track_id)
);

-- Convites enviados por pessoa e por dia (dia de São Paulo). Cancelar não devolve a vaga
create table if not exists public.shared_invite_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  invites integer not null check (invites >= 0),
  primary key (user_id, day)
);

-- ------------------------------------------------------------- acesso (RLS)
alter table public.shared_playlists       enable row level security;
alter table public.shared_playlist_tracks enable row level security;
alter table public.shared_invite_usage    enable row level security;

-- A convidada pendente não lê nada: o que ela vê do convite vem do aviso e de pending_invites()
drop policy if exists shared_playlists_select on public.shared_playlists;
create policy shared_playlists_select on public.shared_playlists
  for select to authenticated
  using (owner_id = (select auth.uid()) or (guest_id = (select auth.uid()) and status = 'active'));

drop policy if exists shared_playlists_insert on public.shared_playlists;
create policy shared_playlists_insert on public.shared_playlists
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists shared_playlists_update on public.shared_playlists;
create policy shared_playlists_update on public.shared_playlists
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- As faixas seguem a lista: dona sempre, convidada só quando ativa. A consulta não volta às faixas (sem recursão)
drop policy if exists shared_playlist_tracks_member on public.shared_playlist_tracks;
create policy shared_playlist_tracks_member on public.shared_playlist_tracks
  for all to authenticated
  using (exists (select 1 from public.shared_playlists p where p.id = playlist_id
                  and (p.owner_id = (select auth.uid()) or (p.guest_id = (select auth.uid()) and p.status = 'active'))))
  with check (exists (select 1 from public.shared_playlists p where p.id = playlist_id
                  and (p.owner_id = (select auth.uid()) or (p.guest_id = (select auth.uid()) and p.status = 'active'))));

-- Permissão por coluna: nenhum cliente grava owner_id, guest_id, status, invited_at, nem apaga a lista
revoke all on public.shared_playlists, public.shared_playlist_tracks, public.shared_invite_usage from anon, authenticated;
grant select, insert (id, owner_id, name), update (name) on public.shared_playlists to authenticated;
grant select, delete, insert (playlist_id, track_id, track, position, added_by), update (position)
  on public.shared_playlist_tracks to authenticated;
grant all on public.shared_playlists, public.shared_playlist_tracks, public.shared_invite_usage to service_role;

-- A 0007 só revogou de anon, e o padrão do Supabase dá tudo a authenticated nas tabelas novas: nos avisos a
-- pessoa só lê e marca como lido (INV-NOT-02)
revoke all on public.user_notifications from authenticated;
grant select, update (read_at) on public.user_notifications to authenticated;

-- ----------------------------------------------------------------- gatilhos
-- Conta apagada: o "on delete set null" da convidada devolve a lista à dona
create or replace function public.shared_playlist_solo() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.guest_id is null then
    new.status := 'solo';
    new.invited_at := null;
  end if;
  return new;
end $$;

drop trigger if exists shared_playlists_solo on public.shared_playlists;
create trigger shared_playlists_solo before update on public.shared_playlists
  for each row execute function public.shared_playlist_solo();

drop trigger if exists shared_playlists_touch on public.shared_playlists;
create trigger shared_playlists_touch before update on public.shared_playlists
  for each row execute function public.touch_updated_at();

-- Até 100 listas compartilhadas por pessoa (o teto das pessoais). A trava evita que duas gravações passem juntas
create or replace function public.shared_playlist_cap() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Linha de outra pessoa: o RLS recusa em seguida, sem trava nem contagem
  if new.owner_id is distinct from coalesce(auth.uid(), new.owner_id) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('colab:' || new.owner_id::text, 0));
  if (select count(*) from public.shared_playlists where owner_id = new.owner_id) >= 100 then
    raise exception 'limite de 100 playlists compartilhadas por usuário' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists shared_playlists_cap on public.shared_playlists;
create trigger shared_playlists_cap before insert on public.shared_playlists
  for each row execute function public.shared_playlist_cap();

-- added_by é sempre quem grava; no máximo 500 faixas por lista, com a linha da lista travada durante a contagem
create or replace function public.shared_track_before_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null then
    new.added_by := auth.uid();
    new.added_at := now();
    -- Quem não participa é recusada pelo RLS em seguida, sem travar a lista nem revelar se está cheia
    if not exists (select 1 from public.shared_playlists p where p.id = new.playlist_id
                    and (p.owner_id = auth.uid() or (p.guest_id = auth.uid() and p.status = 'active'))) then
      return new;
    end if;
  end if;
  perform 1 from public.shared_playlists where id = new.playlist_id for no key update;
  -- Reenvio de uma faixa que já está lá não conta: o "on conflict" resolve
  if exists (select 1 from public.shared_playlist_tracks where playlist_id = new.playlist_id and track_id = new.track_id) then
    return new;
  end if;
  if (select count(*) from public.shared_playlist_tracks where playlist_id = new.playlist_id) >= 500 then
    raise exception 'limite de 500 faixas por playlist' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists shared_playlist_tracks_insert on public.shared_playlist_tracks;
create trigger shared_playlist_tracks_insert before insert on public.shared_playlist_tracks
  for each row execute function public.shared_track_before_insert();

-- ------------------------------------------------------- funções internas
-- O nome mostrado nos avisos. A 0009 (perfis) substitui o corpo com "create or replace". Só é criada se ainda não
-- existir, para reaplicar este arquivo não voltar ao texto neutro. Nunca devolve e-mail.
do $do$
begin
  if to_regprocedure('public.colab_actor_name(uuid)') is null then
    create function public.colab_actor_name(p_user uuid) returns text
    language sql stable set search_path = public, pg_temp
    as $$ select 'Alguém'::text $$;
  end if;
end $do$;

-- Grava o aviso de uma mudança do vínculo (INV-COLAB-06): texto em português e os ids, sem e-mail
create or replace function public.colab_notify(p_to uuid, p_actor uuid, p_kind text, p_playlist uuid, p_name text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  -- Os dois textos livres são cortados aqui, para o aviso nunca passar dos 2 KB e desfazer a ação (INV-COLAB-06)
  v_who   text := left(public.colab_actor_name(p_actor), 40);
  v_name  text := left(p_name, 60);
  v_count integer;
  v_title text;
  v_body  text;
begin
  select count(*) into v_count from public.shared_playlist_tracks where playlist_id = p_playlist;
  case p_kind
    when 'colab_invite' then
      v_title := 'Convite para colaborar';
      v_body := format('%s convidou você para "%s" (%s %s).', v_who, v_name, v_count, case when v_count = 1 then 'faixa' else 'faixas' end);
    when 'colab_accepted' then
      v_title := 'Convite aceito';
      v_body := format('%s aceitou o convite para "%s".', v_who, v_name);
    when 'colab_declined' then
      v_title := 'Convite recusado';
      v_body := format('%s recusou o convite para "%s". A playlist continua com você.', v_who, v_name);
    when 'colab_cancelled' then
      v_title := 'Convite cancelado';
      v_body := format('%s cancelou o convite para "%s".', v_who, v_name);
    when 'colab_expired' then
      v_title := 'Convite expirado';
      v_body := format('O convite de "%s" para %s expirou sem resposta. A playlist continua com você.', v_name, v_who);
    when 'colab_removed' then
      v_title := 'Acesso removido';
      v_body := format('%s removeu você da playlist "%s".', v_who, v_name);
    when 'colab_left' then
      v_title := 'Saída da playlist';
      v_body := format('%s saiu da playlist "%s". As faixas continuam com você.', v_who, v_name);
    when 'colab_deleted' then
      v_title := 'Playlist excluída';
      v_body := format('%s excluiu a playlist "%s".', v_who, v_name);
  end case;
  perform public.notify_user(p_to, p_kind, jsonb_build_object(
    'title', v_title, 'body', v_body,
    'playlistId', p_playlist, 'playlistName', v_name, 'trackCount', v_count,
    'actorId', p_actor, 'actorName', v_who
  ));
end $$;

-- Desfaz os convites com mais de 30 dias em que a pessoa está (como dona ou convidada) e avisa a dona. O "for update"
-- reconfere o estado depois da trava, então duas consultas ao mesmo tempo não avisam duas vezes
create or replace function public.colab_expire(p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
begin
  for r in
    select id, owner_id, guest_id, name from public.shared_playlists
     where status = 'pending' and invited_at < now() - interval '30 days'
       and (owner_id = p_user or guest_id = p_user)
     order by id
       for update
  loop
    update public.shared_playlists set guest_id = null, status = 'solo', invited_at = null where id = r.id;
    perform public.colab_notify(r.owner_id, r.guest_id, 'colab_expired', r.id, r.name);
  end loop;
end $$;

-- Quantas colaborativas contam para a pessoa: ativas (dona ou convidada) mais os convites pendentes que ela fez
create or replace function public.colab_count(p_user uuid) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::integer from public.shared_playlists
   where (status = 'active' and (owner_id = p_user or guest_id = p_user))
      or (status = 'pending' and owner_id = p_user and invited_at >= now() - interval '30 days')
$$;

-- ----------------------------------------------- funções chamadas pelo app
create or replace function public.invite_to_playlist(p_playlist uuid, p_to uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me    uuid := auth.uid();
  v_day   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_list  public.shared_playlists%rowtype;
  v_today integer;
begin
  -- Uma ação de convite por vez para a pessoa: os limites não passam em paralelo
  perform pg_advisory_xact_lock(hashtextextended('colab:' || v_me::text, 0));
  perform public.colab_expire(v_me);

  select * into v_list from public.shared_playlists where id = p_playlist and owner_id = v_me for update;
  if not found then
    raise exception 'playlist não encontrada' using errcode = 'CL004';
  end if;
  if p_to is null or p_to = v_me or not exists (select 1 from auth.users where id = p_to) then
    raise exception 'pessoa inválida para o convite' using errcode = 'CL005';
  end if;
  if v_list.status <> 'solo' then
    raise exception 'a playlist já tem convite ou convidada' using errcode = 'CL003';
  end if;
  if public.colab_count(v_me) >= 10 then
    raise exception 'limite de 10 playlists colaborativas' using errcode = 'CL001';
  end if;

  delete from public.shared_invite_usage where user_id = v_me and day < v_day;
  insert into public.shared_invite_usage (user_id, day, invites) values (v_me, v_day, 1)
  on conflict (user_id, day) do update
    set invites = public.shared_invite_usage.invites + 1
    where public.shared_invite_usage.invites < 10
  returning invites into v_today;
  if v_today is null then
    raise exception 'limite de 10 convites por dia' using errcode = 'CL002';
  end if;

  update public.shared_playlists set guest_id = p_to, status = 'pending', invited_at = now() where id = p_playlist;
  perform public.colab_notify(p_to, v_me, 'colab_invite', p_playlist, v_list.name);
end $$;

-- Devolve 'accepted', 'declined' ou 'expired' (sem erro, para a expiração ficar gravada)
create or replace function public.respond_to_invite(p_playlist uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me    uuid := auth.uid();
  v_list  public.shared_playlists%rowtype;
  v_stale boolean;
begin
  if p_accept is null then
    raise exception 'resposta ausente' using errcode = '22004';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('colab:' || v_me::text, 0));
  v_stale := exists (select 1 from public.shared_playlists where id = p_playlist and guest_id = v_me
                      and status = 'pending' and invited_at < now() - interval '30 days');
  perform public.colab_expire(v_me);
  if v_stale then
    return 'expired';
  end if;

  select * into v_list from public.shared_playlists
   where id = p_playlist and guest_id = v_me and status = 'pending' for update;
  if not found then
    raise exception 'convite não encontrado' using errcode = 'CL004';
  end if;

  if p_accept then
    if public.colab_count(v_me) >= 10 then
      raise exception 'limite de 10 playlists colaborativas' using errcode = 'CL001';
    end if;
    update public.shared_playlists set status = 'active' where id = p_playlist;
    perform public.colab_notify(v_list.owner_id, v_me, 'colab_accepted', p_playlist, v_list.name);
    return 'accepted';
  end if;

  update public.shared_playlists set guest_id = null, status = 'solo', invited_at = null where id = p_playlist;
  perform public.colab_notify(v_list.owner_id, v_me, 'colab_declined', p_playlist, v_list.name);
  return 'declined';
end $$;

-- A dona desiste do convite pendente. Devolve 'cancelled' ou 'expired'
create or replace function public.cancel_invite(p_playlist uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me    uuid := auth.uid();
  v_list  public.shared_playlists%rowtype;
  v_stale boolean;
begin
  v_stale := exists (select 1 from public.shared_playlists where id = p_playlist and owner_id = v_me
                      and status = 'pending' and invited_at < now() - interval '30 days');
  perform public.colab_expire(v_me);
  if v_stale then
    return 'expired';
  end if;

  select * into v_list from public.shared_playlists
   where id = p_playlist and owner_id = v_me and status = 'pending' for update;
  if not found then
    raise exception 'convite não encontrado' using errcode = 'CL004';
  end if;
  update public.shared_playlists set guest_id = null, status = 'solo', invited_at = null where id = p_playlist;
  perform public.colab_notify(v_list.guest_id, v_me, 'colab_cancelled', p_playlist, v_list.name);
  return 'cancelled';
end $$;

create or replace function public.remove_guest(p_playlist uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me   uuid := auth.uid();
  v_list public.shared_playlists%rowtype;
begin
  select * into v_list from public.shared_playlists
   where id = p_playlist and owner_id = v_me and status = 'active' for update;
  if not found then
    raise exception 'playlist sem convidada' using errcode = 'CL004';
  end if;
  update public.shared_playlists set guest_id = null, status = 'solo', invited_at = null where id = p_playlist;
  perform public.colab_notify(v_list.guest_id, v_me, 'colab_removed', p_playlist, v_list.name);
end $$;

create or replace function public.leave_playlist(p_playlist uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me   uuid := auth.uid();
  v_list public.shared_playlists%rowtype;
begin
  select * into v_list from public.shared_playlists
   where id = p_playlist and guest_id = v_me and status = 'active' for update;
  if not found then
    raise exception 'playlist não encontrada' using errcode = 'CL004';
  end if;
  update public.shared_playlists set guest_id = null, status = 'solo', invited_at = null where id = p_playlist;
  perform public.colab_notify(v_list.owner_id, v_me, 'colab_left', p_playlist, v_list.name);
end $$;

-- A dona exclui a lista (as faixas vão junto) e a outra pessoa, se houver, é avisada
create or replace function public.delete_shared_playlist(p_playlist uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me   uuid := auth.uid();
  v_list public.shared_playlists%rowtype;
begin
  perform public.colab_expire(v_me);
  select * into v_list from public.shared_playlists where id = p_playlist and owner_id = v_me for update;
  if not found then
    raise exception 'playlist não encontrada' using errcode = 'CL004';
  end if;
  if v_list.guest_id is not null then
    perform public.colab_notify(v_list.guest_id, v_me, 'colab_deleted', p_playlist, v_list.name);
  end if;
  delete from public.shared_playlists where id = p_playlist;
end $$;

-- Os convites pendentes em que a pessoa está, depois de desfazer os vencidos. É a "consulta" do convite
create or replace function public.pending_invites()
returns table (playlist_id uuid, name text, track_count integer, owner_id uuid, owner_name text,
               guest_id uuid, guest_name text, invited_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := auth.uid();
begin
  perform public.colab_expire(v_me);
  return query
    select p.id, p.name,
           (select count(*)::integer from public.shared_playlist_tracks t where t.playlist_id = p.id),
           p.owner_id, public.colab_actor_name(p.owner_id),
           p.guest_id, public.colab_actor_name(p.guest_id),
           p.invited_at
      from public.shared_playlists p
     where p.status = 'pending' and (p.owner_id = v_me or p.guest_id = v_me)
     order by p.invited_at, p.id;
end $$;

-- ------------------------------------------------------- quem pode executar
-- Funções internas: ninguém chama pela API
revoke all on function
  public.shared_playlist_solo(), public.shared_playlist_cap(), public.shared_track_before_insert(),
  public.colab_actor_name(uuid), public.colab_notify(uuid, uuid, text, uuid, text),
  public.colab_expire(uuid), public.colab_count(uuid)
  from public, anon, authenticated;

revoke all on function
  public.invite_to_playlist(uuid, uuid), public.respond_to_invite(uuid, boolean), public.cancel_invite(uuid),
  public.remove_guest(uuid), public.leave_playlist(uuid), public.delete_shared_playlist(uuid), public.pending_invites()
  from public, anon;
grant execute on function
  public.invite_to_playlist(uuid, uuid), public.respond_to_invite(uuid, boolean), public.cancel_invite(uuid),
  public.remove_guest(uuid), public.leave_playlist(uuid), public.delete_shared_playlist(uuid), public.pending_invites()
  to authenticated;
