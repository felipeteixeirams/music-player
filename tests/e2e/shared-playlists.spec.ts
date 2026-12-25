import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { nav, openLibrary, stubApi, track } from './fixtures';
import { MOCK_URL, testUser } from './supabaseMock';

type User = ReturnType<typeof testUser>;
const PHONE = { viewport: { width: 414, height: 896 }, serviceWorkers: 'block', colorScheme: 'dark' } as const;
const PHOTO = '/avatars/open-peeps/peep-03.svg';
const TRACKS = [track(1, 'Primeira Faixa', 'Artista Um'), track(2, 'Segunda Faixa', 'Artista Um')];

interface State {
  playlists: { id: string; name: string }[];
  playlist_tracks: { track_id: string }[];
  shared: { id: string; status: string; guest_id: string | null; tracks: string[] }[];
}
const state = async (request: APIRequestContext, user: User) => (await (await request.get(`${MOCK_URL}/__state/${user.id}`)).json()) as State;
const seed = (request: APIRequestContext, data: object) => request.post(`${MOCK_URL}/__colab`, { data });

/** A person with a complete profile (name and photo), unless told otherwise. */
async function person(request: APIRequestContext, name: string, photo: string | null = PHOTO): Promise<User> {
  const user = testUser(name.toLowerCase().replace(/\s/g, ''));
  await seed(request, { profiles: [{ user_id: user.id, display_name: name, code: '4821', photo }] });
  return user;
}

/** An account that already has the playlist "Treino" with two tracks. */
async function ownerWithPlaylist(request: APIRequestContext, name = 'Bruno', photo: string | null = PHOTO) {
  const user = await person(request, name, photo);
  const id = crypto.randomUUID();
  await seed(request, { personal: { userId: user.id, id, name: 'Treino', tracks: TRACKS } });
  return { user, id };
}

async function open(page: Page, user: User) {
  await stubApi(page, { user });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
}

async function openPlaylists(page: Page) {
  await openLibrary(page);
  await page.getByRole('button', { name: /^Playlists/ }).click();
}

async function openPlaylist(page: Page, name = 'Treino') {
  await openPlaylists(page);
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

/** LAYOUT-3: what used to be a button on the screen is an entry of the "⋯" of the playlist, or of the track. */
const options = (page: Page) => page.getByRole('button', { name: 'Opções da playlist' });
const menu = (page: Page) => page.getByRole('dialog', { name: 'Opções da playlist' });
async function choose(page: Page, action: string) {
  await options(page).click();
  await menu(page).getByRole('button', { name: action, exact: true }).click();
}
async function removeFromPlaylist(page: Page, title: string) {
  await page.getByRole('button', { name: `Mais ações de ${title}`, exact: true }).click();
  await page.getByRole('dialog', { name: `Ações de ${title}` }).getByRole('button', { name: 'Remover da playlist' }).click();
}

const sheetOf = (page: Page) => page.getByRole('dialog', { name: 'Convidar para colaborar' });

async function invite(page: Page, guest: string) {
  await page.getByRole('button', { name: 'Colaborar' }).click();
  await sheetOf(page).getByRole('button', { name: new RegExp(guest) }).click();
  await page.getByRole('button', { name: 'Enviar convite' }).click();
}

async function device(browser: Browser, user: User) {
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await open(page, user);
  return { context, page };
}

test('COLAB-3 AC1 INV-COLAB-05: a folha mostra o contador, a busca e só as pessoas com perfil completo, sem a própria', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request, 'Dona Sozinha');
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);
  await person(request, `Caio ${stamp}`);
  await person(request, `Sem Foto ${stamp}`, null);
  await open(page, user);
  await openPlaylist(page);
  await page.getByRole('button', { name: 'Colaborar' }).click();

  const sheet = sheetOf(page);
  await expect(sheet.getByText('0 de 10 playlists colaborativas')).toBeVisible();
  await expect(sheet.getByRole('button', { name: new RegExp(`Ana ${stamp}.*#4821`) })).toBeVisible();
  await expect(sheet.getByText(`Sem Foto ${stamp}`)).toHaveCount(0);
  await expect(sheet.getByText('Dona Sozinha')).toHaveCount(0);
  await sheet.getByRole('searchbox', { name: 'Buscar pessoa' }).fill(`caio ${stamp}`);
  await expect(sheet.getByRole('button', { name: new RegExp(`Caio ${stamp}`) })).toBeVisible();
  await expect(sheet.getByText(`Ana ${stamp}`)).toHaveCount(0);
});

test('COLAB-3 AC2: sem foto, quem convida vê a explicação e chega à edição do perfil', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request, 'Bruno', null);
  await open(page, user);
  await openPlaylist(page);
  await page.getByRole('button', { name: 'Colaborar' }).click();
  const sheet = sheetOf(page);
  await expect(sheet.getByText(/precisa ter nome e foto/)).toBeVisible();
  await expect(sheet.getByRole('searchbox')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Editar perfil' }).click();
  const profile = page.getByRole('dialog', { name: 'Perfil' });
  await profile.getByRole('radio', { name: 'Avatar 1', exact: true }).click();
  await profile.getByRole('button', { name: 'Salvar' }).click();
  await expect(profile.getByTestId('profile-handle')).toBeVisible();
  await profile.getByRole('button', { name: 'Fechar perfil' }).click();
  await expect(sheet.getByRole('searchbox', { name: 'Buscar pessoa' })).toBeVisible();
});

test('COLAB-3 AC3 INV-COLAB-05: com 10 colaborativas a folha mostra o motivo no lugar da busca', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request);
  const other = await person(request, 'Outra Pessoa');
  await seed(request, {
    shared: Array.from({ length: 10 }, (_, i) => ({ id: crypto.randomUUID(), owner_id: user.id, guest_id: other.id, status: 'active', name: `Cheia ${i}` }))
  });
  await open(page, user);
  await openPlaylist(page);
  await page.getByRole('button', { name: 'Colaborar' }).click();
  const sheet = sheetOf(page);
  await expect(sheet.getByText('10 de 10 playlists colaborativas')).toBeVisible();
  await expect(sheet.getByText(/Você já tem 10 playlists colaborativas/)).toBeVisible();
  await expect(sheet.getByRole('searchbox')).toHaveCount(0);
});

test('COLAB-3 AC4 AC8: convidar mostra "aguardando", move a playlist sem perder faixas e permite cancelar', async ({ page, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const guest = await person(request, `Ana ${user.id.slice(0, 6)}`);
  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${user.id.slice(0, 6)}`);

  await expect(page.getByText(`Convite enviado a Ana ${user.id.slice(0, 6)} · aguardando`)).toBeVisible();
  await expect(page.getByText('Segunda Faixa')).toBeVisible();
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);
  expect((await state(request, user)).shared).toEqual([{ id, status: 'pending', guest_id: guest.id, tracks: ['deezer-1', 'deezer-2'] }]);

  await choose(page, 'Cancelar convite');
  await expect(page.getByText(/aguardando/)).toHaveCount(0);
  await expect(page.getByText('Segunda Faixa')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Colaborar' })).toBeVisible();
  expect((await state(request, user)).shared[0]).toMatchObject({ status: 'solo', tracks: ['deezer-1', 'deezer-2'] });
});

test('COLAB-3 AC5 AC6: a convidada vê quem, o nome e as faixas nos Avisos; ao aceitar, a playlist aparece para as duas', async ({ page, browser, request }) => {
  const { user } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  const guest = await person(request, `Ana ${stamp}`);
  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect(page.getByText(/aguardando/)).toBeVisible();

  const other = await device(browser, guest);
  await other.page.getByRole('button', { name: 'Avisos, 1 novo' }).click();
  // AVISOS-3 AC1 AC4 AC5 INV-NOT-04: with the card on screen the sentence appears once, and the box is not "empty"
  const sentence = other.page.getByText('Bruno convidou você para "Treino" (2 faixas).');
  await expect(other.page.getByRole('button', { name: 'Recusar' })).toBeVisible();
  await expect(sentence).toHaveCount(1);
  await expect(sentence).toBeVisible();
  await expect(other.page.getByText('Nenhum aviso por enquanto.')).toHaveCount(0);
  await other.page.getByRole('button', { name: 'Aceitar' }).click();
  await expect(other.page.getByRole('button', { name: 'Aceitar' })).toHaveCount(0);
  await expect(other.page.getByText(/Convite aceito/)).toBeVisible();
  // AVISOS-3 AC2: once answered, the notice is back in the list
  await expect(other.page.getByRole('list', { name: 'Avisos' }).getByText('Bruno convidou você para "Treino" (2 faixas).')).toBeVisible();

  await nav(other.page, 'Início').click();
  await openPlaylists(other.page);
  const row = other.page.getByRole('button', { name: /^Treino/ });
  await expect(row).toContainText('com Bruno');
  await row.click();
  await expect(other.page.getByText('Segunda Faixa')).toBeVisible();
  await expect(other.page.getByRole('button', { name: 'Colaborar' })).toHaveCount(0);

  await page.reload();
  await openPlaylists(page);
  await expect(page.getByRole('button', { name: /^Treino/ })).toContainText(`com Ana ${stamp}`);
  await other.context.close();
});

test('AVISOS-3 AC3 INV-NOT-04: sem conseguir ler os convites pendentes, o aviso aparece na lista', async ({ page, browser, request }) => {
  const { user } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  const guest = await person(request, `Ana ${stamp}`);
  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect(page.getByText(/aguardando/)).toBeVisible();

  const other = await device(browser, guest);
  await other.page.route('**/rest/v1/rpc/pending_invites', (route) => route.fulfill({ status: 500, json: { message: 'fora do ar' } }));
  await other.page.getByRole('button', { name: 'Avisos, 1 novo' }).click();
  await expect(other.page.getByRole('list', { name: 'Avisos' }).getByText('Bruno convidou você para "Treino" (2 faixas).')).toBeVisible();
  await expect(other.page.getByRole('button', { name: 'Aceitar' })).toHaveCount(0);
  await other.context.close();
});

test('COLAB-3 AC5 AC6: ao recusar, a playlist volta a ser só da dona, com as faixas', async ({ page, browser, request }) => {
  const { user } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  const guest = await person(request, `Ana ${stamp}`);
  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect(page.getByText(/aguardando/)).toBeVisible();

  const other = await device(browser, guest);
  await other.page.getByRole('button', { name: 'Avisos, 1 novo' }).click();
  await other.page.getByRole('button', { name: 'Recusar' }).click();
  await expect(other.page.getByRole('button', { name: 'Recusar' })).toHaveCount(0);
  await nav(other.page, 'Início').click();
  await openPlaylists(other.page);
  await expect(other.page.getByRole('button', { name: /^Treino/ })).toHaveCount(0);

  await page.reload();
  await openPlaylist(page);
  await expect(page.getByText('Segunda Faixa')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Colaborar' })).toBeVisible();
  await expect(page.getByText(/aguardando|com Ana/)).toHaveCount(0);
  await other.context.close();
});

test('COLAB-3 AC6: convite expirado não oferece Aceitar e a playlist volta à dona com as faixas', async ({ page, browser, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  const guest = await person(request, `Ana ${stamp}`);
  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect(page.getByText(/aguardando/)).toBeVisible();
  await seed(request, { expire: id });

  const other = await device(browser, guest);
  await openLibrary(other.page);
  await other.page.getByRole('button', { name: /^Avisos/ }).click();
  await expect(other.page.getByText('Convite para colaborar')).toBeVisible();
  await expect(other.page.getByRole('button', { name: 'Aceitar' })).toHaveCount(0);

  await page.reload();
  await openPlaylist(page);
  await expect(page.getByRole('button', { name: 'Colaborar' })).toBeVisible();
  await expect(page.getByText('Segunda Faixa')).toBeVisible();
  await other.context.close();
});

test('COLAB-3 AC2 AC3: para aceitar é preciso nome e foto, e no limite de 10 a tela diz o motivo', async ({ page, request }) => {
  const owner = await person(request, 'Dona do Convite');
  const guest = await person(request, 'Sem Foto Ainda', null);
  await seed(request, {
    shared: [
      { id: crypto.randomUUID(), owner_id: owner.id, guest_id: guest.id, status: 'pending', name: 'Festa', invited_at: new Date().toISOString() },
      ...Array.from({ length: 10 }, (_, i) => ({ id: crypto.randomUUID(), owner_id: owner.id, guest_id: guest.id, status: 'active', name: `Cheia ${i}` }))
    ]
  });
  await open(page, guest);
  await openLibrary(page);
  await page.getByRole('button', { name: /^Avisos/ }).click();
  await page.getByRole('button', { name: 'Aceitar' }).click();
  await expect(page.getByText(/precisa ter nome e foto/)).toBeVisible();
  await page.getByRole('button', { name: 'Editar perfil' }).click();
  const profile = page.getByRole('dialog', { name: 'Perfil' });
  await profile.getByRole('radio', { name: 'Avatar 1', exact: true }).click();
  await profile.getByRole('button', { name: 'Salvar' }).click();
  await expect(profile.getByTestId('profile-handle')).toBeVisible();
  await profile.getByRole('button', { name: 'Fechar perfil' }).click();
  await expect(page.getByRole('status')).toContainText('Você já tem 10 playlists colaborativas');
  await expect(page.getByRole('button', { name: 'Aceitar' })).toBeVisible();
});

test('COLAB-3 AC7: sem rede o app avisa e não enfileira o convite', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);
  await open(page, user);
  await openPlaylist(page);
  await page.getByRole('button', { name: 'Colaborar' }).click();
  await sheetOf(page).getByRole('button', { name: new RegExp(`Ana ${stamp}`) }).click();
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Enviar convite' }).click();
  await expect(sheetOf(page).getByRole('alert')).toContainText('Sem conexão');

  await page.context().setOffline(false);
  await page.waitForTimeout(1500);
  const after = await state(request, user);
  expect(after.shared).toEqual([]);
  expect(after.playlists).toHaveLength(1);
});

test('COLAB-3 AC8 INV-COLAB-08: outro aparelho da mesma conta, com mudança pendente, não recria a pessoal nem perde a faixa', async ({ page, browser, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);

  // The second device has the playlist, goes without the account and adds a third track
  const other = await device(browser, user);
  await openPlaylists(other.page);
  await expect(other.page.getByRole('button', { name: /^Treino/ })).toBeVisible();
  await other.page.route('**/rest/v1/**', (route) => route.abort());
  await nav(other.page, 'Início').click();
  // Exact: the row is a button too, and its name includes this one
  await other.page.getByRole('button', { name: 'Adicionar Rock Um a uma playlist', exact: true }).click();
  const save = other.page.getByRole('dialog', { name: 'Salvar em favoritos e playlists' });
  await save.getByRole('button', { name: /Treino/ }).click();
  await save.getByRole('button', { name: 'Pronto' }).click();

  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);

  await other.page.unroute('**/rest/v1/**');
  await other.page.reload();
  await expect
    .poll(async () => {
      const s = await state(request, user);
      return [s.playlists.length, s.shared.find((l) => l.id === id)?.tracks.length];
    })
    .toEqual([0, 3]);
  await openPlaylists(other.page);
  await expect(other.page.getByRole('button', { name: /^Treino/ })).toHaveCount(1);
  await other.context.close();
});

test('COLAB-3 AC8 INV-COLAB-08 R-1: outro aparelho aberto e sincronizado adiciona uma faixa depois da mudança, e ela não se perde', async ({ page, browser, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);

  // The second device is open with the playlist in step with the account, and stays open
  const other = await device(browser, user);
  await openPlaylists(other.page);
  await expect(other.page.getByRole('button', { name: /^Treino/ })).toBeVisible();
  await nav(other.page, 'Início').click();
  await other.page.waitForTimeout(1500);

  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);

  // Without reloading: its push carries only the new track, and the account refuses it (the personal row is gone)
  await other.page.getByRole('button', { name: 'Adicionar Rock Um a uma playlist', exact: true }).click();
  const save = other.page.getByRole('dialog', { name: 'Salvar em favoritos e playlists' });
  await save.getByRole('button', { name: /Treino/ }).click();
  await save.getByRole('button', { name: 'Pronto' }).click();

  await expect
    .poll(async () => {
      const s = await state(request, user);
      return [s.playlists.length, s.shared.find((l) => l.id === id)?.tracks.length];
    })
    .toEqual([0, 3]);
  await openPlaylists(other.page);
  const row = other.page.getByRole('button', { name: /^Treino/ });
  await expect(row).toHaveCount(1);
  await row.click();
  await expect(other.page.getByText('Rock Um').first()).toBeVisible();
  await other.context.close();
});

/** Another device of the account takes a track out of the shared list (the screens for it come with COLAB-4). */
const removeShared = (request: APIRequestContext, user: User, id: string, trackId: string) =>
  request.delete(`${MOCK_URL}/rest/v1/shared_playlist_tracks?playlist_id=eq.${id}&track_id=eq.${trackId}`, {
    headers: { Authorization: `Bearer ${user.session.access_token}` }
  });

/** Adds "Rock Um" to the playlist from the home screen. */
async function addRock(page: Page, playlist: RegExp) {
  await page.getByRole('button', { name: 'Adicionar Rock Um a uma playlist', exact: true }).click();
  const save = page.getByRole('dialog', { name: 'Salvar em favoritos e playlists' });
  await save.getByRole('button', { name: playlist }).click();
  await save.getByRole('button', { name: 'Pronto' }).click();
}

test('COLAB-3 AC8 INV-COLAB-08 N-1: aparelho desatualizado e sem pendência não devolve a faixa tirada da compartilhada', async ({ page, browser, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);
  const other = await device(browser, user);
  await openPlaylists(other.page);
  await expect(other.page.getByRole('button', { name: /^Treino/ })).toBeVisible();
  await other.page.waitForTimeout(1500);

  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);
  await removeShared(request, user, id, 'deezer-1');

  // The other device catches up, as when the network returns
  await other.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(other.page.getByRole('button', { name: /^Treino.*convite pendente/ })).toHaveCount(1);
  await other.page.waitForTimeout(1500);
  const after = await state(request, user);
  expect(after.playlists).toEqual([]);
  expect(after.shared[0].tracks).toEqual(['deezer-2']);
  await other.context.close();
});

test('COLAB-3 AC8 INV-COLAB-08 N-1: com outra faixa pendente, só ela entra na compartilhada; a tirada não volta', async ({ page, browser, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);
  const other = await device(browser, user);
  await openPlaylists(other.page);
  await expect(other.page.getByRole('button', { name: /^Treino/ })).toBeVisible();
  await other.page.waitForTimeout(1500);
  await other.page.route('**/rest/v1/**', (route) => route.abort());
  await nav(other.page, 'Início').click();
  await addRock(other.page, /Treino/);

  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);
  await removeShared(request, user, id, 'deezer-1');

  await other.page.unroute('**/rest/v1/**');
  await other.page.reload();
  await expect.poll(async () => (await state(request, user)).shared[0].tracks.length).toBe(2);
  await other.page.waitForTimeout(1500);
  const after = await state(request, user);
  expect(after.playlists).toEqual([]);
  expect(after.shared[0].tracks).toContain('deezer-2');
  expect(after.shared[0].tracks).not.toContain('deezer-1');
  await other.context.close();
});

test('COLAB-3 AC8 INV-COLAB-08 N-2: a recusa da playlist movida não perde a faixa de outra playlist nem o favorito do mesmo envio', async ({ page, browser, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  const second = crypto.randomUUID();
  await seed(request, { personal: { userId: user.id, id: second, name: 'Estrada', tracks: [TRACKS[0]] } });
  await person(request, `Ana ${stamp}`);
  const other = await device(browser, user);
  await openPlaylists(other.page);
  await expect(other.page.getByRole('button', { name: /^Estrada/ })).toBeVisible();
  await nav(other.page, 'Início').click();
  await other.page.waitForTimeout(1500);

  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(1);

  // The three changes in one go, within the wait before a push
  await other.page.getByRole('button', { name: 'Adicionar Rock Um a uma playlist', exact: true }).click();
  const save = other.page.getByRole('dialog', { name: 'Salvar em favoritos e playlists' });
  await save.getByRole('button', { name: /Treino/ }).click();
  await save.getByRole('button', { name: /Estrada/ }).click();
  await save.getByRole('button', { name: /^Músicas curtidas/ }).click();

  await expect
    .poll(async () => {
      const s = (await state(request, user)) as State & { favorites: unknown[] };
      return [s.playlists.map((p) => p.name), s.playlist_tracks.length, s.favorites.length, s.shared.find((l) => l.id === id)?.tracks.length];
    })
    .toEqual([['Estrada'], 2, 1, 3]);
  await save.getByRole('button', { name: 'Pronto' }).click();
  await openPlaylists(other.page);
  await other.page.getByRole('button', { name: /^Estrada/ }).click();
  await expect(other.page.getByText('Rock Um').first()).toBeVisible();
  await other.context.close();
});

test('COLAB-3 AC8 INV-COLAB-08 N-3: a faixa tirada no aparelho e ainda não enviada não volta no convite', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);
  await open(page, user);
  await openPlaylist(page);
  await expect(page.getByText('Primeira Faixa')).toBeVisible();
  await page.waitForTimeout(1500);
  // The removal cannot reach the account
  await page.route('**/rest/v1/playlist_tracks?*', (route) => (route.request().method() === 'DELETE' ? route.abort() : route.fallback()));
  await removeFromPlaylist(page, 'Primeira Faixa');
  await expect(page.getByText('Primeira Faixa')).toHaveCount(0);
  await invite(page, `Ana ${stamp}`);
  await expect(page.getByText(/aguardando/)).toBeVisible();
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);
  expect((await state(request, user)).shared[0].tracks).toEqual(['deezer-2']);
});

test('COLAB-3: sem a migração no banco, a opção de colaborar some e a playlist pessoal segue', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request);
  await stubApi(page, { user });
  await page.route('**/rest/v1/rpc/pending_invites', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202"}' })
  );
  await page.goto('/');
  await openPlaylist(page);
  await options(page).click();
  await expect(menu(page).getByRole('button', { name: 'Renomear playlist' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Colaborar' })).toHaveCount(0);
});

// ------------------------------------------------------- COLAB-4: editar a duas

const sharedRow = (page: Page) => page.getByRole('button', { name: /^Treino/ });
const titles = (page: Page) => page.locator('main h3');
/** The app looks at the account again, as when the network returns or it comes back to the front. */
const wake = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

/** An active shared list of two people, with "Primeira Faixa" and "Segunda Faixa". */
async function couple(request: APIRequestContext, status: 'active' | 'pending' | 'solo' = 'active') {
  const owner = await person(request, 'Dona Bia');
  const guest = await person(request, 'Ana Convidada');
  const id = crypto.randomUUID();
  const row = {
    id,
    owner_id: owner.id,
    guest_id: status === 'solo' ? null : guest.id,
    status,
    name: 'Treino',
    ...(status === 'pending' ? { invited_at: new Date().toISOString() } : {})
  };
  await seed(request, { shared: [row] });
  await request.post(`${MOCK_URL}/rest/v1/shared_playlist_tracks`, {
    headers: { Authorization: `Bearer ${owner.session.access_token}` },
    data: TRACKS.map((t, position) => ({ playlist_id: id, track_id: t.id, track: t, position }))
  });
  return { owner, guest, id, row };
}
const sharedIds = async (request: APIRequestContext, owner: User) => (await state(request, owner)).shared[0].tracks;

test('COLAB-4 AC1 AC2 AC4 INV-COLAB-04: as duas adicionam, movem e removem, veem a mesma ordem e quem adicionou', async ({ page, browser, request }) => {
  const { owner, guest } = await couple(request);
  await open(page, owner);
  const other = await device(browser, guest);

  await addRock(other.page, /Treino/);
  await openPlaylist(other.page);
  await expect(titles(other.page)).toHaveText(['Primeira Faixa', 'Segunda Faixa', 'Rock Um']);
  await expect(other.page.getByText('Adicionada por você')).toBeVisible();
  await expect(other.page.getByText('Adicionadas por Dona Bia')).toBeVisible();
  await expect.poll(() => sharedIds(request, owner)).toEqual(['deezer-1', 'deezer-2', 'deezer-11']);

  // The owner opens the playlist and sees it; then moves the last one to the top
  await openPlaylist(page);
  await expect(titles(page)).toHaveText(['Primeira Faixa', 'Segunda Faixa', 'Rock Um']);
  await expect(page.getByText('Adicionada por Ana Convidada')).toBeVisible();
  await choose(page, 'Reordenar');
  await page.getByRole('button', { name: 'Mover Rock Um para cima' }).click();
  await page.getByRole('button', { name: 'Mover Rock Um para cima' }).click();
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect.poll(() => sharedIds(request, owner)).toEqual(['deezer-11', 'deezer-1', 'deezer-2']);

  // The guest comes back to the app and sees the new order; her removal reaches the owner
  await wake(other.page);
  await expect(titles(other.page)).toHaveText(['Rock Um', 'Primeira Faixa', 'Segunda Faixa']);
  await removeFromPlaylist(other.page, 'Primeira Faixa');
  await expect(titles(other.page)).toHaveText(['Rock Um', 'Segunda Faixa']);
  await expect.poll(() => sharedIds(request, owner), { timeout: 15_000 }).toEqual(['deezer-11', 'deezer-2']);
  await wake(page);
  await expect(titles(page)).toHaveText(['Rock Um', 'Segunda Faixa']);
  await other.context.close();
});

test('COLAB-4 AC2: remover oferece "Desfazer", que devolve a faixa no lugar e com quem a adicionou', async ({ page, request }) => {
  const { guest, owner } = await couple(request);
  await open(page, guest);
  await openPlaylist(page);
  await removeFromPlaylist(page, 'Primeira Faixa');
  await expect(titles(page)).toHaveText(['Segunda Faixa']);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(titles(page)).toHaveText(['Primeira Faixa', 'Segunda Faixa']);
  await expect(page.getByText('Adicionadas por Dona Bia')).toBeVisible();
  await page.waitForTimeout(7000);
  expect(await sharedIds(request, owner)).toEqual(['deezer-1', 'deezer-2']);
});

test('COLAB-4 AC3 INV-COLAB-03: sem rede a faixa fica na fila, aparece na tela e vai uma vez só quando a rede volta', async ({ page, request }) => {
  const { owner, guest } = await couple(request);
  await open(page, guest);
  await openPlaylists(page);
  await expect(sharedRow(page)).toBeVisible();
  await nav(page, 'Início').click();
  await page.context().setOffline(true);
  await addRock(page, /Treino/);
  await openPlaylist(page);
  await expect(titles(page)).toHaveText(['Primeira Faixa', 'Segunda Faixa', 'Rock Um']);
  expect(await sharedIds(request, owner)).toHaveLength(2);
  await page.context().setOffline(false);
  await expect.poll(() => sharedIds(request, owner)).toEqual(['deezer-1', 'deezer-2', 'deezer-11']);
  await wake(page);
  await expect(titles(page)).toHaveText(['Primeira Faixa', 'Segunda Faixa', 'Rock Um']);
});

test('COLAB-4 AC3: a mudança recusada pelo banco é descartada com aviso', async ({ page, request }) => {
  const { owner, guest, row } = await couple(request);
  await open(page, guest);
  await openPlaylists(page);
  await expect(sharedRow(page)).toBeVisible();
  await nav(page, 'Início').click();
  await page.context().setOffline(true);
  await addRock(page, /Treino/);
  // Meanwhile the guest lost access
  await seed(request, { shared: [{ ...row, guest_id: null, status: 'solo' }] });
  await page.context().setOffline(false);
  await expect(page.getByRole('alert').filter({ hasText: 'não foi aceita' })).toContainText('Treino');
  await openPlaylists(page);
  await expect(sharedRow(page)).toHaveCount(0);
  expect(await sharedIds(request, owner)).toHaveLength(2);
});

for (const status of ['pending', 'solo'] as const) {
  const state_ = status === 'pending' ? 'com o convite pendente' : 'de volta a só da dona';
  test(`COLAB-4 AC6: ${state_}, a dona adiciona, move e remove`, async ({ page, request }) => {
    const { owner } = await couple(request, status);
    // "solo" is only shown when the list got as far as an invite: a change to the row marks it
    if (status === 'solo') {
      await request.patch(`${MOCK_URL}/rest/v1/shared_playlists?owner_id=eq.${owner.id}`, {
        headers: { Authorization: `Bearer ${owner.session.access_token}` },
        data: { name: 'Treino' }
      });
    }
    await open(page, owner);
    await addRock(page, /Treino/);
    await openPlaylist(page);
    await choose(page, 'Reordenar');
    await page.getByRole('button', { name: 'Mover Rock Um para cima' }).click();
    await page.getByRole('button', { name: 'Concluir' }).click();
    await removeFromPlaylist(page, 'Primeira Faixa');
    await expect.poll(() => sharedIds(request, owner), { timeout: 15_000 }).toEqual(['deezer-11', 'deezer-2']);
  });
}

test('COLAB-4 AC5: a playlist pessoal segue como antes, sem "adicionada por" e sem nada nas tabelas compartilhadas', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request);
  await open(page, user);
  await addRock(page, /Treino/);
  await openPlaylist(page);
  await removeFromPlaylist(page, 'Primeira Faixa');
  await expect(titles(page).first()).toHaveText('Segunda Faixa');
  await expect(page.getByText(/Adicionad. por/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
  await expect.poll(async () => (await state(request, user)).playlist_tracks.map((t) => t.track_id)).toEqual(['deezer-2', 'deezer-11']);
  expect((await state(request, user)).shared).toEqual([]);
});

test('COLAB-4 AC7 INV-COLAB-08: remoção sem rede numa playlist já movida sai também da compartilhada', async ({ page, browser, request }) => {
  const { user, id } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);
  const other = await device(browser, user);
  await openPlaylist(other.page);
  await expect(other.page.getByText('Segunda Faixa')).toBeVisible();
  await other.page.waitForTimeout(1500);
  await other.page.route('**/rest/v1/**', (route) => route.abort());
  await removeFromPlaylist(other.page, 'Primeira Faixa');

  await open(page, user);
  await openPlaylist(page);
  await invite(page, `Ana ${stamp}`);
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);
  expect((await state(request, user)).shared[0].tracks).toEqual(['deezer-1', 'deezer-2']);

  await other.page.unroute('**/rest/v1/**');
  await other.page.reload();
  await expect
    .poll(async () => (await state(request, user)).shared.find((l) => l.id === id)?.tracks, { timeout: 15_000 })
    .toEqual(['deezer-2']);
  expect((await state(request, user)).playlists).toEqual([]);
  await other.context.close();
});

/** Invites, and "closes" the app (no more calls reach the account) once the request that matches has been answered. */
async function inviteAndClose(page: Page, request: APIRequestContext, user: User, last: { method: string; path: string }) {
  let closed = false;
  await page.route('**/rest/v1/**', async (route) => {
    if (closed) return route.abort();
    const matches = route.request().url().includes(last.path) && route.request().method() === last.method;
    if (!matches) return route.continue();
    const response = await route.fetch();
    closed = true;
    await route.fulfill({ response });
  });
  const stamp = user.id.slice(0, 6);
  await invite(page, `Ana ${stamp}`);
  await expect.poll(() => closed).toBe(true);
  await page.waitForTimeout(1000);
  return (await state(request, user)).shared[0].id;
}

test('COLAB-4 AC7 INV-COLAB-08: app fechado logo depois do convite não traz de volta, ao reabrir, a faixa removida', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request);
  await person(request, `Ana ${user.id.slice(0, 6)}`);
  await open(page, user);
  await openPlaylist(page);
  const id = await inviteAndClose(page, request, user, { method: 'POST', path: 'rpc/invite_to_playlist' });
  // The account still has the whole personal copy
  expect((await state(request, user)).playlist_tracks).toHaveLength(2);
  await removeShared(request, user, id, 'deezer-1');

  await page.unroute('**/rest/v1/**');
  await page.reload();
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);
  await page.waitForTimeout(1500);
  expect((await state(request, user)).shared[0].tracks).toEqual(['deezer-2']);
});

test('COLAB-4 AC7 INV-COLAB-08: app fechado depois de esvaziar a pessoal, outro aparelho não traz de volta a faixa removida', async ({ page, browser, request }) => {
  const { user } = await ownerWithPlaylist(request);
  await person(request, `Ana ${user.id.slice(0, 6)}`);
  await open(page, user);
  await openPlaylist(page);
  const id = await inviteAndClose(page, request, user, { method: 'DELETE', path: '/playlist_tracks' });
  expect((await state(request, user)).playlist_tracks).toEqual([]);
  await removeShared(request, user, id, 'deezer-1');

  const again = await device(browser, user);
  await again.page.waitForTimeout(2500);
  await page.unroute('**/rest/v1/**');
  await page.reload();
  await expect.poll(async () => (await state(request, user)).playlists.length).toBe(0);
  await page.waitForTimeout(1500);
  expect((await state(request, user)).shared[0].tracks).toEqual(['deezer-2']);
  await again.context.close();
});

test('COLAB-4 AC7 INV-COLAB-08 R-1: aparelho com pendência sem relação não devolve à pessoal esvaziada a faixa removida da compartilhada', async ({ page, browser, request }) => {
  const { user } = await ownerWithPlaylist(request);
  await person(request, `Ana ${user.id.slice(0, 6)}`);
  // The second device is in step with the account, goes without it and favorites something else
  const other = await device(browser, user);
  await openPlaylist(other.page);
  await expect(other.page.getByText('Segunda Faixa')).toBeVisible();
  await other.page.waitForTimeout(1500);
  await other.page.route('**/rest/v1/**', (route) => route.abort());
  await nav(other.page, 'Início').click();
  await other.page.getByRole('button', { name: 'Adicionar Rock Um a uma playlist', exact: true }).click();
  const save = other.page.getByRole('dialog', { name: 'Salvar em favoritos e playlists' });
  await save.getByRole('button', { name: /curtidas/i }).click();
  await save.getByRole('button', { name: 'Pronto' }).click();

  await open(page, user);
  await openPlaylist(page);
  const id = await inviteAndClose(page, request, user, { method: 'DELETE', path: '/playlist_tracks' });
  await removeShared(request, user, id, 'deezer-1');

  await other.page.unroute('**/rest/v1/**');
  await other.page.reload();
  await expect.poll(async () => (await state(request, user)).playlists.length, { timeout: 15_000 }).toBe(0);
  await other.page.waitForTimeout(1500);
  expect((await state(request, user)).shared[0].tracks).toEqual(['deezer-2']);
  await other.context.close();
});

test('COLAB-4 AC7 INV-COLAB-08 R-2: convite gravado com a resposta perdida e sem rede para conferir não traz de volta a faixa removida', async ({ page, request }) => {
  const { user } = await ownerWithPlaylist(request);
  await person(request, `Ana ${user.id.slice(0, 6)}`);
  await open(page, user);
  await openPlaylist(page);
  let closed = false;
  await page.route('**/rest/v1/**', async (route) => {
    if (closed) return route.abort();
    if (!route.request().url().includes('rpc/invite_to_playlist')) return route.continue();
    await route.fetch();
    closed = true;
    await route.abort();
  });
  await invite(page, `Ana ${user.id.slice(0, 6)}`).catch(() => undefined);
  await expect.poll(() => closed).toBe(true);
  await page.waitForTimeout(1500);
  const id = (await state(request, user)).shared[0].id;
  await removeShared(request, user, id, 'deezer-1');

  await page.unroute('**/rest/v1/**');
  await page.reload();
  await expect.poll(async () => (await state(request, user)).playlists.length, { timeout: 15_000 }).toBe(0);
  await page.waitForTimeout(1500);
  expect((await state(request, user)).shared[0].tracks).toEqual(['deezer-2']);
});

// ------------------------------------------------------- COLAB-5: remover, sair, excluir

const confirm = (page: Page) => page.getByRole('alertdialog');

test('COLAB-5 AC1 AC3 INV-COLAB-10: a dona remove a convidada, com confirmação, e fica com as faixas; ela não vê "Sair"', async ({ page, browser, request }) => {
  const { owner, guest } = await couple(request);
  await open(page, owner);
  const other = await device(browser, guest);
  await openPlaylist(other.page);
  await addRock(page, /Treino/);
  await openPlaylist(page);

  await options(page).click();
  await expect(menu(page).getByRole('button', { name: /Sair/ })).toHaveCount(0);
  await menu(page).getByRole('button', { name: 'Remover Ana Convidada' }).click();
  await expect(confirm(page)).toContainText('Ana Convidada perde o acesso. As faixas ficam com você.');
  await confirm(page).getByRole('button', { name: 'Cancelar' }).click();
  expect((await state(request, owner)).shared[0].status).toBe('active');

  await options(page).click();
  await menu(page).getByRole('button', { name: 'Remover Ana Convidada' }).click();
  await confirm(page).getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(page.getByText('com Ana Convidada')).toHaveCount(0);
  await expect(titles(page)).toHaveText(['Primeira Faixa', 'Segunda Faixa', 'Rock Um']);
  await expect(page.getByRole('button', { name: 'Colaborar' })).toBeVisible();
  expect((await state(request, owner)).shared[0]).toMatchObject({ status: 'solo', guest_id: null });

  await wake(other.page);
  await expect(other.page.getByText('Esta playlist não existe mais.')).toBeVisible();
  await other.context.close();
});

test('COLAB-5 AC1 AC3 INV-COLAB-10: excluir diz o efeito para as duas, some para as duas e não toca nas playlists pessoais', async ({ page, browser, request }) => {
  const { owner, guest } = await couple(request);
  await seed(request, { personal: { userId: owner.id, id: crypto.randomUUID(), name: 'Estrada', tracks: [TRACKS[0]] } });
  await open(page, owner);
  const other = await device(browser, guest);
  await openPlaylists(other.page);
  await expect(sharedRow(other.page)).toBeVisible();
  await openPlaylist(page);

  await options(page).click();
  await menu(page).getByRole('button', { name: 'Excluir playlist' }).click();
  await expect(confirm(page)).toContainText('Isto apaga "Treino" para você e para Ana Convidada. Não dá para desfazer.');
  await confirm(page).getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Nova playlist' })).toBeVisible();
  await expect(sharedRow(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Estrada/ })).toBeVisible();
  const after = await state(request, owner);
  expect(after.shared).toEqual([]);
  expect(after.playlists.map((p) => p.name)).toEqual(['Estrada']);
  expect(after.playlist_tracks).toHaveLength(1);

  await wake(other.page);
  await expect(sharedRow(other.page)).toHaveCount(0);
  await other.context.close();
});

test('COLAB-5 AC1 AC3 INV-COLAB-10: a dona renomeia a compartilhada e, com o convite pendente, pode excluí-la', async ({ page, request }) => {
  const { owner } = await couple(request, 'pending');
  await open(page, owner);
  await openPlaylist(page);
  await choose(page, 'Renomear playlist');
  await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Corrida');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Corrida' })).toBeVisible();
  // The account has the new name (read as the owner, like the app does)
  const headers = { Authorization: `Bearer ${owner.session.access_token}` };
  await expect
    .poll(async () => (await (await request.get(`${MOCK_URL}/rest/v1/shared_playlists?owner_id=eq.${owner.id}`, { headers })).json()) as { name: string }[])
    .toMatchObject([{ name: 'Corrida' }]);

  await choose(page, 'Excluir playlist');
  await expect(confirm(page)).toContainText('o convite a Ana Convidada deixa de valer');
  await confirm(page).getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect.poll(async () => (await state(request, owner)).shared).toEqual([]);
});

test('COLAB-5 AC2 AC3 INV-COLAB-10: a convidada sai, perde o acesso, e o que ela adicionou (até sem rede) fica com a dona', async ({ page, request }) => {
  const { owner, guest } = await couple(request);
  await open(page, guest);
  await openPlaylists(page);
  await expect(sharedRow(page)).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  await nav(page, 'Início').click();
  // The account takes no track for now: the addition waits on the device
  await page.route('**/rest/v1/shared_playlist_tracks?on_conflict=*', (route) => route.abort());
  await addRock(page, /Treino/);
  await openPlaylist(page);
  await expect(page.getByRole('button', { name: 'Renomear playlist' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Excluir playlist' })).toHaveCount(0);
  await options(page).click();
  await expect(menu(page).getByRole('button', { name: /Renomear|Excluir/ })).toHaveCount(0);
  await menu(page).getByRole('button', { name: 'Cancelar' }).click();

  const leave = async () => {
    await options(page).click();
    await expect(menu(page).getByRole('button', { name: /Excluir|Remover/ })).toHaveCount(0);
    await menu(page).getByRole('button', { name: 'Sair da playlist' }).click();
    await expect(confirm(page)).toContainText('Você perde o acesso a "Treino". As faixas que você adicionou ficam com Dona Bia.');
    await confirm(page).getByRole('button', { name: 'Sair', exact: true }).click();
  };
  // While it cannot be sent, leaving would lose it: the person stays and is told
  await leave();
  await expect(page.getByRole('alert').filter({ hasText: 'ainda não foram enviadas' })).toBeVisible();
  expect((await state(request, owner)).shared[0].status).toBe('active');

  await page.unroute('**/rest/v1/shared_playlist_tracks?on_conflict=*');
  await leave();
  await expect(sharedRow(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Nova playlist' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'não foi aceita' })).toHaveCount(0);
  expect((await state(request, owner)).shared[0]).toMatchObject({ status: 'solo', tracks: ['deezer-1', 'deezer-2', 'deezer-11'] });
});

test('COLAB-5 AC1 INV-COLAB-10: sem rede excluir avisa e não fica para depois', async ({ page, request }) => {
  const { owner } = await couple(request);
  await open(page, owner);
  await openPlaylist(page);
  await options(page).click();
  await menu(page).getByRole('button', { name: 'Excluir playlist' }).click();
  await page.context().setOffline(true);
  await confirm(page).getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Sem conexão' })).toBeVisible();
  await page.context().setOffline(false);
  await page.waitForTimeout(1500);
  expect((await state(request, owner)).shared).toHaveLength(1);
});

// ------------------------------------------------------- LAYOUT-3: topo e linhas da playlist

const main = (page: Page) => page.locator('main');
const actionRow = (page: Page) => page.getByRole('group', { name: 'Ações da playlist' });

test('LAYOUT-3 AC1: sob o nome ficam a foto do perfil e o ➕ "Colaborar", só para quem pode colaborar; "com Fulano" continua', async ({ page, browser, request }) => {
  const { user } = await ownerWithPlaylist(request);
  const stamp = user.id.slice(0, 6);
  await person(request, `Ana ${stamp}`);
  await open(page, user);
  await openPlaylist(page);
  await expect(main(page).getByRole('img', { name: 'Sua foto' })).toHaveAttribute('src', PHOTO);
  await expect(page.getByRole('button', { name: 'Colaborar' })).toBeVisible();
  await invite(page, `Ana ${stamp}`);
  await expect(page.getByText(`Convite enviado a Ana ${stamp} · aguardando`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Colaborar' })).toHaveCount(0);

  // A guest without a photo: the icon, the name of the other person, and no ➕
  const { guest } = await couple(request);
  await seed(request, { profiles: [{ user_id: guest.id, display_name: 'Ana Convidada', code: '4821', photo: null }] });
  const other = await device(browser, guest);
  await openPlaylist(other.page);
  await expect(main(other.page).getByRole('img', { name: 'Sem foto' })).toBeVisible();
  await expect(other.page.getByText('com Dona Bia')).toBeVisible();
  await expect(other.page.getByRole('button', { name: 'Colaborar' })).toHaveCount(0);
  await other.context.close();
});

test('LAYOUT-3 AC2: a linha de ações tem só o ⋯, o aleatório e o ▶; sem faixas os dois ficam desabilitados', async ({ page, browser, request }) => {
  const { user } = await ownerWithPlaylist(request);
  await seed(request, { personal: { userId: user.id, id: crypto.randomUUID(), name: 'Vazia', tracks: [] } });
  await open(page, user);
  const check = async (page: Page, disabled: boolean) => {
    const buttons = actionRow(page).getByRole('button');
    await expect(buttons).toHaveCount(3);
    for (const [index, name] of ['Opções da playlist', 'Aleatório', 'Tocar'].entries()) {
      await expect(buttons.nth(index)).toHaveAccessibleName(name);
    }
    for (const name of ['Aleatório', 'Tocar']) {
      await expect(actionRow(page).getByRole('button', { name, exact: true })).toBeEnabled({ enabled: !disabled });
    }
    const [left, right] = [(await buttons.nth(0).boundingBox())!, (await buttons.nth(1).boundingBox())!];
    expect(right.x - (left.x + left.width)).toBeGreaterThan(100);
  };
  await openPlaylist(page);
  await check(page, false);
  await nav(page, 'Início').click();
  await openPlaylists(page);
  await page.getByRole('button', { name: /^Vazia/ }).click();
  await check(page, true);

  const { owner } = await couple(request);
  const other = await device(browser, owner);
  await openPlaylist(other.page);
  await expect(other.page.getByText('com Ana Convidada')).toBeVisible();
  await check(other.page, false);
  await other.context.close();
});

test('LAYOUT-3 AC3: o ⋯ reúne as ações que cada playlist já oferecia a cada pessoa, e nenhuma outra', async ({ page, browser, request }) => {
  const entries = async (target: Page, expected: string[]) => {
    await options(target).click();
    await expect(menu(target).getByRole('button')).toHaveText([...expected, 'Cancelar']);
    await menu(target).getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(menu(target)).toHaveCount(0);
  };
  const { user } = await ownerWithPlaylist(request);
  await open(page, user);
  await openPlaylist(page);
  await entries(page, ['Reordenar', 'Ordenar por título', 'Ordenar por artista', 'Renomear playlist', 'Colaborar', 'Apagar playlist']);
  // The delete keeps its confirmation, and the entry "Colaborar" opens the same sheet
  await choose(page, 'Apagar playlist');
  await expect(page.getByRole('alertdialog', { name: 'Apagar playlist?' })).toBeVisible();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  await choose(page, 'Colaborar');
  await expect(sheetOf(page)).toBeVisible();

  const cases = [
    ['pending', ['Reordenar', 'Renomear playlist', 'Cancelar convite', 'Excluir playlist']],
    ['solo', ['Reordenar', 'Renomear playlist', 'Colaborar', 'Excluir playlist']],
    ['active', ['Reordenar', 'Renomear playlist', 'Remover Ana Convidada', 'Excluir playlist']]
  ] as const;
  for (const [status, expected] of cases) {
    const { owner, guest } = await couple(request, status);
    if (status === 'solo') {
      await request.patch(`${MOCK_URL}/rest/v1/shared_playlists?owner_id=eq.${owner.id}`, {
        headers: { Authorization: `Bearer ${owner.session.access_token}` },
        data: { name: 'Treino' }
      });
    }
    const device_ = await device(browser, owner);
    await openPlaylist(device_.page);
    await entries(device_.page, [...expected]);
    await device_.context.close();
    if (status === 'active') {
      const other = await device(browser, guest);
      await openPlaylist(other.page);
      await entries(other.page, ['Reordenar', 'Sair da playlist']);
      await other.context.close();
    }
  }
});

test('LAYOUT-3 AC4: reordenando, "Concluir" fica à vista sem abrir o menu', async ({ page, browser, request }) => {
  const reorder = async (page: Page) => {
    await openPlaylist(page);
    await expect(page.getByRole('button', { name: 'Concluir' })).toHaveCount(0);
    await choose(page, 'Reordenar');
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Concluir', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Concluir', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Reordenar faixas da playlist' })).toHaveCount(0);
  };
  const { user } = await ownerWithPlaylist(request);
  await open(page, user);
  await reorder(page);
  const { owner } = await couple(request);
  const other = await device(browser, owner);
  await reorder(other.page);
  await other.context.close();
});

test('LAYOUT-3 AC5: na playlist a faixa só tem o ⋯, que favorita e remove', async ({ page, browser, request }) => {
  const run = async (page: Page) => {
    const rows = page.locator('main [role=button]');
    const sheet = page.getByRole('dialog', { name: 'Ações de Primeira Faixa' });
    const more = page.getByRole('button', { name: 'Mais ações de Primeira Faixa', exact: true });
    await openPlaylist(page);
    await expect(rows).toHaveCount(2);
    await expect(rows.first().locator('button')).toHaveCount(1);
    await more.click();
    for (const name of ['Tocar a seguir', 'Adicionar à fila', 'Favoritar', 'Remover da playlist']) {
      await expect(sheet.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await sheet.getByRole('button', { name: 'Favoritar', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await more.click();
    await sheet.getByRole('button', { name: 'Remover dos favoritos', exact: true }).click();
    await more.click();
    await expect(sheet.getByRole('button', { name: 'Favoritar', exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Remover da playlist' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(titles(page)).toHaveText(['Segunda Faixa']);
  };
  const { user } = await ownerWithPlaylist(request);
  await open(page, user);
  await run(page);
  const { owner } = await couple(request);
  const other = await device(browser, owner);
  await run(other.page);
  await other.page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(titles(other.page)).toHaveText(['Primeira Faixa', 'Segunda Faixa']);
  await other.context.close();
});
