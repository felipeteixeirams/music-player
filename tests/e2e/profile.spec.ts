import { expect, test, type Locator, type Page } from '@playwright/test';
import { stubApi } from './fixtures';
import { MOCK_URL, testUser } from './supabaseMock';

const stored = async (page: Page, userId: string) =>
  ((await (await page.request.get(`${MOCK_URL}/__state/${userId}`)).json()) as { profiles: { display_name: string; code: string; photo: string | null }[] }).profiles;

async function openSettings(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ajustes' }).first().click();
  return page.getByRole('dialog', { name: 'Ajustes' });
}

async function openProfile(page: Page) {
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: /Editar perfil/ }).click();
  return page.getByRole('dialog', { name: 'Perfil' });
}

/** An image of the given size, drawn in the page. */
async function image(page: Page, width: number, height: number) {
  const data = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#2a7';
      context.fillRect(0, 0, w, h);
      context.fillStyle = '#fc3';
      context.fillRect(w / 4, h / 4, w / 2, h / 2);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    [width, height]
  );
  return { name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

test('COLAB-2 AC1 AC2: em Ajustes a pessoa grava nome e avatar e vê o nome com o código de 4 dígitos', async ({ page }) => {
  const user = testUser('bruno');
  await stubApi(page, { user });
  const sheet = await openProfile(page);

  await sheet.getByRole('textbox', { name: 'Nome de exibição' }).fill('  Bruno  ');
  await sheet.getByRole('radio', { name: 'Avatar 3', exact: true }).click();
  await sheet.getByRole('button', { name: 'Salvar' }).click();

  await expect(sheet.getByTestId('profile-handle')).toHaveText(/^Bruno #\d{4}$/);
  const [row] = await stored(page, user.id);
  expect(row.display_name).toBe('Bruno');
  expect(row.photo).toBe('/avatars/open-peeps/peep-03.svg');
  // The art is served by the app itself
  expect((await page.request.get(row.photo!)).headers()['content-type']).toContain('image/svg+xml');

  await sheet.getByRole('button', { name: 'Fechar perfil' }).click();
  const settings = page.getByRole('dialog', { name: 'Ajustes' });
  await expect(settings.getByText(`Bruno #${row.code}`)).toBeVisible();

  // A second save keeps the code
  await settings.getByRole('button', { name: /Editar perfil/ }).click();
  await sheet.getByRole('textbox', { name: 'Nome de exibição' }).fill('Bruno Lima');
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect(sheet.getByTestId('profile-handle')).toHaveText(`Bruno Lima #${row.code}`);
});

test('COLAB-2 AC1: nome vazio ou com mais de 40 caracteres não é gravado, com o motivo na tela', async ({ page }) => {
  const user = testUser();
  await stubApi(page, { user });
  const sheet = await openProfile(page);
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect(sheet.getByRole('alert')).toContainText('Escreva um nome');
  await sheet.getByRole('textbox', { name: 'Nome de exibição' }).fill('a'.repeat(41));
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect(sheet.getByRole('alert')).toContainText('40');
  expect(await stored(page, user.id)).toHaveLength(0);
});

test('COLAB-2 AC3: uma foto retangular passa pelo corte quadrado e é gravada como JPEG de 512x512', async ({ page }) => {
  const user = testUser();
  await stubApi(page, { user });
  const sheet = await openProfile(page);
  await sheet.getByRole('textbox', { name: 'Nome de exibição' }).fill('Ana');

  await sheet.getByLabel('Enviar foto').setInputFiles(await image(page, 900, 600));
  const crop = page.getByRole('dialog', { name: 'Cortar foto' });
  await expect(crop).toBeVisible();
  await crop.getByRole('slider', { name: 'Aproximar' }).fill('1.5');
  await crop.getByRole('button', { name: 'Usar foto' }).click();
  await expect(crop).toBeHidden();
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect(sheet.getByTestId('profile-handle')).toBeVisible();

  const [row] = await stored(page, user.id);
  expect(row.photo).toMatch(/^data:image\/jpeg;base64,\/9j\//);
  const size = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, row.photo!);
  expect(size).toEqual([512, 512]);
});

test('COLAB-2 AC4: outro formato ou imagem menor que 200 px é recusado com o motivo', async ({ page }) => {
  await stubApi(page);
  const sheet = await openProfile(page);
  const input = sheet.getByLabel('Enviar foto');

  await input.setInputFiles({ name: 'animada.png', mimeType: 'image/png', buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') });
  await expect(sheet.getByRole('alert')).toContainText('JPEG, PNG ou WebP');

  await input.setInputFiles(await image(page, 199, 600));
  await expect(sheet.getByRole('alert')).toContainText('200');
  await expect(page.getByRole('dialog', { name: 'Cortar foto' })).toHaveCount(0);
});

test('COLAB-2 AC6: quem não escolheu foto vê a imagem genérica e o perfil aparece como incompleto', async ({ page }) => {
  const user = testUser();
  await stubApi(page, { user });
  const sheet = await openProfile(page);
  await expect(sheet.getByRole('img', { name: 'Sem foto' })).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Nome de exibição' }).fill('Ana');
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect(sheet.getByTestId('profile-handle')).toBeVisible();
  await expect(sheet.getByRole('img', { name: 'Sem foto' })).toBeVisible();
  await expect(sheet.getByText('Perfil incompleto: escolha um avatar ou envie uma foto.')).toBeVisible();
  expect((await stored(page, user.id))[0].photo).toBeNull();

  await sheet.getByRole('radio', { name: 'Avatar 1', exact: true }).click();
  await expect(sheet.getByRole('img', { name: 'Sem foto' })).toHaveCount(0);
  await expect(sheet.getByText(/Perfil incompleto/)).toHaveCount(0);
});

test('COLAB-2: sem a tabela no banco, o perfil diz que está indisponível e o resto dos Ajustes segue', async ({ page }) => {
  await stubApi(page);
  await page.route('**/rest/v1/profiles*', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST205","message":"relation does not exist"}' })
  );
  const settings = await openSettings(page);
  await expect(settings.getByTestId('account-email')).toBeVisible();
  await settings.getByRole('button', { name: /Editar perfil/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Perfil' });
  await expect(sheet.getByText('Perfil indisponível')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Salvar' })).toHaveCount(0);
});

test('COLAB-2 R-1: em tela baixa o fundo da folha cobre também o fim do conteúdo rolável', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await stubApi(page);
  const sheet = await openProfile(page);
  const note = sheet.getByText(/nunca o seu e-mail/);
  await note.scrollIntoViewIfNeeded();
  const background = (await sheet.locator('.material-thick').boundingBox())!;
  for (const target of [sheet.getByRole('button', { name: 'Salvar' }), note]) {
    const box = (await target.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(background.y);
    expect(box.y + box.height).toBeLessThanOrEqual(background.y + background.height);
  }
});

const failure = { status: 500, contentType: 'application/json', body: '{"message":"falhou"}' };

test('COLAB-2 R-2: depois de uma falha na leitura, fechar e reabrir o perfil lê de novo', async ({ page }) => {
  await stubApi(page);
  let failing = true;
  await page.route('**/rest/v1/profiles*', (route) => (failing ? route.fulfill(failure) : route.continue()));
  const sheet = await openProfile(page);
  await expect(sheet.getByText('Não foi possível carregar o perfil')).toBeVisible();

  failing = false;
  await sheet.getByRole('button', { name: 'Fechar perfil' }).click();
  await page.getByRole('dialog', { name: 'Ajustes' }).getByRole('button', { name: /Editar perfil/ }).click();
  await expect(sheet.getByRole('button', { name: 'Salvar' })).toBeVisible();
});

async function saveName(page: Page, name: string) {
  const sheet = page.getByRole('dialog', { name: 'Perfil' });
  await sheet.getByRole('textbox', { name: 'Nome de exibição' }).fill(name);
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect(sheet.getByTestId('profile-handle')).toContainText(`${name} #`);
  await sheet.getByRole('button', { name: 'Fechar perfil' }).click();
}

test('COLAB-2 R-3: uma releitura que falha não apaga o perfil já carregado', async ({ page }) => {
  await stubApi(page);
  await openProfile(page);
  await saveName(page, 'Ana');
  const settings = page.getByRole('dialog', { name: 'Ajustes' });
  await settings.getByRole('button', { name: 'Fechar ajustes' }).click();

  await page.route('**/rest/v1/profiles*', (route) => route.fulfill(failure));
  const answered = page.waitForResponse('**/rest/v1/profiles*');
  await page.getByRole('button', { name: 'Ajustes' }).first().click();
  await (await answered).finished();
  await settings.getByRole('button', { name: /Editar perfil/ }).click();
  await expect(page.getByRole('dialog', { name: 'Perfil' }).getByTestId('profile-handle')).toContainText('Ana #');
});

test('COLAB-2 R-3: uma releitura que chega atrasada não desfaz o que acabou de ser salvo', async ({ page }) => {
  await stubApi(page);
  await openProfile(page);
  await saveName(page, 'Ana');
  const settings = page.getByRole('dialog', { name: 'Ajustes' });
  await settings.getByRole('button', { name: 'Fechar ajustes' }).click();

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let read = () => {};
  const readDone = new Promise<void>((resolve) => (read = resolve));
  await page.route('**/rest/v1/profiles*', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch(); // the profile as it was before the save
    read();
    await held;
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Ajustes' }).first().click();
  await readDone;
  await settings.getByRole('button', { name: /Editar perfil/ }).click();
  await saveName(page, 'Bia');

  const answered = page.waitForResponse((r) => r.url().includes('/rest/v1/profiles') && r.request().method() === 'GET');
  release();
  await (await answered).finished();
  await expect(settings.getByText(/^Bia #\d{4}$/)).toBeVisible();
  await expect(settings.getByText(/^Ana #/)).toHaveCount(0);
});

const profileForm = (sheet: Locator) => ({
  name: sheet.getByRole('textbox', { name: 'Nome de exibição' }),
  // The label changes with the state, so the button is found by what it does
  button: sheet.locator('button[type="submit"]'),
  status: sheet.getByRole('status')
});

async function saveOnce(sheet: Locator) {
  const { name, button } = profileForm(sheet);
  await name.fill('Ana');
  await button.click();
  await expect(button).toHaveText('✓ Salvo');
}

test('PERFIL-1 AC1 INV-PROF-04: salvo com sucesso, o botão vira "✓ Salvo" em verde por 3 segundos e volta', async ({ page }) => {
  await page.clock.install();
  await stubApi(page);
  const sheet = await openProfile(page);
  const { name, button } = profileForm(sheet);
  await name.fill('Ana');
  // Timers only move when the test says so from here on
  await page.clock.pauseAt(Date.now() + 60_000);
  await button.click();

  await expect(button).toHaveText('✓ Salvo');
  await expect(button).toHaveClass(/\bbg-green-700\b/);
  await expect(button).not.toHaveClass(/\bbg-accent\b/);
  await page.clock.runFor(2900);
  await expect(button).toHaveText('✓ Salvo');
  await page.clock.runFor(200);
  await expect(button).toHaveText('Salvar');
  await expect(button).toHaveClass(/\bbg-accent\b/);
});

test('PERFIL-1 AC2 INV-PROF-04: "Perfil salvo." sai da vista e continua anunciado ao leitor de tela', async ({ page }) => {
  await stubApi(page);
  const sheet = await openProfile(page);
  const { status } = profileForm(sheet);
  // The live region is there before the save, so the change of its text is announced
  await expect(status).toHaveCount(1);
  await expect(status).toHaveText('');
  await saveOnce(sheet);

  await expect(status).toHaveText('Perfil salvo.');
  const box = (await status.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(1);
  expect(box.height).toBeLessThanOrEqual(1);
  await expect(sheet.getByText('Perfil salvo.')).toHaveCount(1);
});

test('PERFIL-1 AC3 INV-PROF-04: mudar o nome ou a foto depois de salvar volta o botão a "Salvar" na hora', async ({ page }) => {
  await stubApi(page);
  const sheet = await openProfile(page);
  const { name, button, status } = profileForm(sheet);

  await saveOnce(sheet);
  await name.fill('Ana Lima');
  await expect(button).toHaveText('Salvar', { timeout: 1000 });
  await expect(status).toHaveText('');

  await button.click();
  await expect(button).toHaveText('✓ Salvo');
  await sheet.getByRole('radio', { name: 'Avatar 2', exact: true }).click();
  await expect(button).toHaveText('Salvar', { timeout: 1000 });

  await button.click();
  await expect(button).toHaveText('✓ Salvo');
  await sheet.getByLabel('Enviar foto').setInputFiles(await image(page, 600, 600));
  await page.getByRole('dialog', { name: 'Cortar foto' }).getByRole('button', { name: 'Usar foto' }).click();
  await expect(button).toHaveText('Salvar', { timeout: 1000 });
});

test('PERFIL-1 AC3 INV-PROF-04: o que mudou enquanto a gravação ia não aparece como salvo', async ({ page }) => {
  const user = testUser();
  await stubApi(page, { user });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/rest/v1/profiles*', async (route) => {
    if (route.request().method() === 'GET') return route.continue();
    await held;
    await route.continue();
  });
  const sheet = await openProfile(page);
  const { name, button, status } = profileForm(sheet);
  await name.fill('Ana');
  await button.click();
  await expect(button).toHaveText('Salvando');
  await name.fill('Ana Lima');
  release();

  await expect(sheet.getByTestId('profile-handle')).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(button).toHaveText('Salvar');
  await expect(status).toHaveText('');
});

test('PERFIL-1 AC4 INV-PROF-04: se salvar falha, o aviso de erro aparece e o botão não fica verde', async ({ page }) => {
  await stubApi(page);
  let failing = false;
  await page.route('**/rest/v1/profiles*', (route) =>
    failing && route.request().method() !== 'GET' ? route.fulfill(failure) : route.continue()
  );
  const sheet = await openProfile(page);
  const { button, status } = profileForm(sheet);
  await saveOnce(sheet);

  // Straight after a success, while the button is still green
  failing = true;
  await button.click();
  await expect(sheet.getByRole('alert')).toHaveText('Não foi possível salvar agora. Confira a conexão e tente de novo.');
  await expect(button).toHaveText('Salvar');
  await expect(button).not.toHaveClass(/\bbg-green-700\b/);
  await expect(status).toHaveText('');
});
