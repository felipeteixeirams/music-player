import { expect, test, type Page } from '@playwright/test';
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
