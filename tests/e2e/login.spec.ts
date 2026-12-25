import { expect, test } from '@playwright/test';
import { nav, stubApi } from './fixtures';
import { EXPIRED_CODE_PREFIX, HOURLY_LIMIT_PREFIX, INVITED_DOMAIN, SMTP_FAILURE_PREFIX, NO_COOLDOWN_PREFIX, testUser, VALID_CODE } from './supabaseMock';

test('sem sessão o app mostra o login e não pede nada ao servidor', async ({ page }) => {
  const requests = await stubApi(page, { signedIn: false });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'AuraStream' })).toBeVisible();
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await expect(nav(page, 'Início')).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('INV-AUTH-04: um e-mail sem convite recebe a mesma resposta, e nenhum código vale (não revela quem tem convite)', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  await page.getByLabel('E-mail').fill('curioso@exemplo.com');
  await page.getByRole('button', { name: 'Receber código' }).click();
  await expect(page.getByText(/tiver convite, o código chega em instantes/)).toBeVisible();

  await page.getByLabel('Código').fill(VALID_CODE);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('incorreto ou expirado');
});

test('com convite: e-mail, código e o app abre; as chamadas levam o login', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  const authorized: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/feed') authorized.push(request.headers().authorization ?? '');
  });

  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser('ana').email);
  await page.getByRole('button', { name: 'Receber código' }).click();

  await page.getByLabel('Código').fill('000000');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('incorreto ou expirado');

  await page.getByLabel('Código').fill(VALID_CODE);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect.poll(() => authorized.length).toBeGreaterThan(0);
  expect(authorized.every((value) => value.startsWith('Bearer '))).toBe(true);

  // The session survives a reload
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
});

test('Ajustes mostra a conta e Sair volta ao login', async ({ page }) => {
  const user = testUser();
  await stubApi(page, { user });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();

  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await expect(page.getByTestId('account-email')).toHaveText(user.email);
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByLabel('E-mail')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('E-mail')).toBeVisible();
});

test('uma sessão recusada pelo servidor (convite retirado) leva de volta ao login', async ({ page }) => {
  await stubApi(page);
  await page.route('**/api/feed', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Sessão expirada"}' }));
  await page.route('**/auth/v1/token**', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: '{"msg":"invalid"}' }));
  await page.goto('/');
  await expect(page.getByLabel('E-mail')).toBeVisible();
  // The screen says why the user is back, instead of silently asking again
  await expect(page.getByTestId('session-notice')).toContainText('sessão terminou ou o acesso foi retirado');
});

test('o código mostra quanto tempo falta, expira e só pode ser pedido de novo depois de 1 minuto', async ({ page }) => {
  await page.clock.install();
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser('ana').email);
  await page.getByRole('button', { name: 'Receber código' }).click();

  await expect(page.getByTestId('code-status')).toHaveText('O código vale por 1:30');
  const resend = page.getByRole('button', { name: /Reenviar código/ });
  await expect(resend).toBeDisabled();
  await expect(resend).toContainText('1:00');

  // 60 s later another code may be asked for, but the server still refuses: it counts the real time
  await page.clock.fastForward(61_000);
  await expect(page.getByTestId('code-status')).toHaveText('O código vale por 0:29');
  await expect(resend).toBeEnabled();
  await resend.click();
  await expect(page.getByRole('alert')).toContainText('Aguarde');

  await page.clock.fastForward(30_000);
  await expect(page.getByTestId('code-status')).toHaveText('Código expirado. Peça um novo.');
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeDisabled();
});

test('reenviar depois do tempo traz um código novo e reinicia a contagem', async ({ page }) => {
  await page.clock.install();
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser(NO_COOLDOWN_PREFIX).email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  // The time is counted from when the code was sent: wait for it to be sent before moving the clock
  await expect(page.getByTestId('code-status')).toHaveText('O código vale por 1:30');
  await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Reenviar código' }).click();
  await expect(page.getByTestId('code-status')).toHaveText('O código vale por 1:30');
  await expect(page.getByRole('button', { name: /Reenviar código em/ })).toBeDisabled();

  await page.getByLabel('Código').fill(VALID_CODE);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
});

test('um código que o servidor já expirou é recusado', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser(EXPIRED_CODE_PREFIX).email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await page.getByLabel('Código').fill(VALID_CODE);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('incorreto ou expirado');
});

test('recarregar a página não zera a espera: o e-mail já usado volta ao código sem pedir outro', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  const { email } = testUser('ana');
  await page.getByLabel('E-mail').fill(email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await expect(page.getByLabel('Código')).toBeVisible();

  await page.reload();
  await page.getByLabel('E-mail').fill(email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await expect(page.getByLabel('Código')).toBeVisible();
  await page.getByLabel('Código').fill(VALID_CODE);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
});

test('quando acabam os e-mails por hora do servidor, a mensagem diz que não é culpa do usuário', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser(HOURLY_LIMIT_PREFIX).email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await expect(page.getByRole('alert')).toContainText('limite de e-mails por hora do servidor');
  // Nenhum código foi enviado: continua na tela do e-mail, e dá para tentar de novo
  await expect(page.getByLabel('Código')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Receber código' })).toBeEnabled();
});

test('quando o servidor não consegue enviar o e-mail, a mensagem diz isso (e não "tente de novo mais tarde")', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser(SMTP_FAILURE_PREFIX).email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await expect(page.getByRole('alert')).toContainText('não conseguiu enviar o e-mail');
  await expect(page.getByLabel('Código')).toHaveCount(0);
});

test('INV-AUTH-01: servidor mal configurado (503) não derruba a sessão do usuário', async ({ page }) => {
  await stubApi(page);
  await page.route('**/api/feed', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Login mal configurado no servidor","code":"server_key_rejected"}' })
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveCount(0);
});

const REDMI_CHROME = 'Mozilla/5.0 (Linux; Android 13; 23028RN4DG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

/** Counts the times the page asks for a WebGL context. */
const countWebGlRequests = (page: import('@playwright/test').Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __webgl: number };
    w.__webgl = 0;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type === 'webgl' || type === 'webgl2') w.__webgl += 1;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest) as never;
    } as typeof original;
  });

test.describe('Android (Redmi, Chrome)', () => {
  test.use({ userAgent: REDMI_CHROME });

  test('INV-AUTH-05: o login e a tela do código abrem sem WebGL, com o brilho em CSS e sem canvas', async ({ page }) => {
    await stubApi(page, { signedIn: false });
    await countWebGlRequests(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'AuraStream' })).toBeVisible();
    await page.getByLabel('E-mail').fill(testUser('ana').email);
    await page.getByRole('button', { name: 'Receber código' }).click();
    // The screen that went black on the phone: the code step stays up and usable
    await expect(page.getByLabel('Código')).toBeVisible();
    await expect(page.getByTestId('code-status')).toBeVisible();
    await expect(page.locator('main canvas')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __webgl: number }).__webgl)).toBe(0);

    await page.getByLabel('Código').fill(VALID_CODE);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  });
});

test('INV-AUTH-05: fora do Android o login continua pedindo o fundo WebGL', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await countWebGlRequests(page);
  await page.goto('/');
  await expect(page.getByLabel('E-mail')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __webgl: number }).__webgl)).toBeGreaterThan(0);
});

test('INV-AUTH-05: se o sistema tira o contexto WebGL, o canvas some e fica só o brilho em CSS', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await page.goto('/');
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await page.evaluate(() => document.querySelector('main canvas')?.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
  await expect(page.locator('main canvas')).toHaveCount(0);
  await expect(page.getByLabel('E-mail')).toBeVisible();
});

const UNAVAILABLE = 'O servidor está indisponível no momento. Tente de novo em um minuto.';

/** The sign-in service failing with a server error on one of its routes. The mock is another origin, hence the CORS header. */
const authFailsWith = (page: import('@playwright/test').Page, route: 'otp' | 'verify', status: number) =>
  page.route(`**/auth/v1/${route}**`, (intercepted) =>
    intercepted.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"msg":"Database error"}' })
  );

test('LOGIN-1 AC1 (INV-AUTH-01): pedir o código com o servidor fora do ar diz que ele está indisponível', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await authFailsWith(page, 'otp', 502);
  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser('ana').email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await expect(page.getByRole('alert')).toHaveText(UNAVAILABLE);
  await expect(page.getByLabel('Código')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Receber código' })).toBeEnabled();
});

test('LOGIN-1 AC3 (INV-AUTH-01): confirmar o código com o servidor fora do ar diz que ele está indisponível', async ({ page }) => {
  await stubApi(page, { signedIn: false });
  await authFailsWith(page, 'verify', 500);
  await page.goto('/');
  await page.getByLabel('E-mail').fill(testUser('ana').email);
  await page.getByRole('button', { name: 'Receber código' }).click();
  await page.getByLabel('Código').fill(VALID_CODE);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(UNAVAILABLE);
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeEnabled();
});
