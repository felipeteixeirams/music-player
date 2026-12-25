import { expect, test, type Page } from '@playwright/test';
import { nav, openLibrary, stubApi } from './fixtures';

const UNREAD = { id: '11111111-1111-4111-8111-111111111111', kind: 'invite', payload: { title: 'Ana convidou você', body: 'Festa de sábado' }, created_at: '2026-11-18T12:00:00.000Z', read_at: null };
const READ = { id: '22222222-2222-4222-8222-222222222222', kind: 'invite', payload: { title: 'Bruno recusou' }, created_at: '2026-11-10T12:00:00.000Z', read_at: '2026-11-10T13:00:00.000Z' };

const bell = (page: Page) => page.getByRole('button', { name: /^Avisos, \d+ novos?$/ });
/** The strip that used to sit under the title of the home screen. */
const strip = (page: Page) => page.getByText(/avisos? novos?$/);
const many = (total: number) => Array.from({ length: total }, (_, i) => ({ ...UNREAD, id: `33333333-3333-4333-8333-${String(i).padStart(12, '0')}` }));

test('AC3 INV-NOT-01: um aviso novo aparece no sino do Início, a caixa mostra a lista e marca como lido ao abrir', async ({ page }) => {
  const reads: string[] = [];
  await stubApi(page, { notices: [UNREAD, READ], noticeReads: reads });
  await page.goto('/');

  await bell(page).click();

  const box = page.getByRole('list', { name: 'Avisos' });
  await expect(box.getByText('Ana convidou você')).toBeVisible();
  await expect(box.getByText('Festa de sábado')).toBeVisible();
  await expect(box.getByText('Bruno recusou')).toBeVisible();
  // Only the one that arrived since the last visit is marked "Novo"
  await expect(box.getByText('Novo', { exact: true })).toHaveCount(1);

  // The read is sent for that notice alone, and the bell goes away
  await expect.poll(() => reads.length).toBe(1);
  expect(reads[0]).toContain(`id=in.(${UNREAD.id})`);
  expect(reads[0]).toContain('read_at=is.null');
  await nav(page, 'Início').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect(bell(page)).toHaveCount(0);
});

test('AVISOS-2 AC1 INV-NOT-01: com aviso novo, o Início não tem faixa no conteúdo', async ({ page }) => {
  await stubApi(page, { notices: [UNREAD, READ] });
  await page.goto('/');
  // The box was read (the bell shows it), so the strip would be there by now
  await expect(bell(page)).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('button', { name: /aviso/i })).toHaveCount(0);
});

test('AVISOS-2 AC2 INV-NOT-01: o sino fica na linha do título, à esquerda da engrenagem e do mesmo tamanho, só na primeira tela do Início', async ({ page }) => {
  await stubApi(page, { notices: [UNREAD] });
  await page.goto('/');
  const gear = page.getByRole('button', { name: 'Abrir ajustes' });
  const title = page.getByRole('heading', { level: 1, name: 'Início' });
  await expect(bell(page)).toBeVisible();
  const [a, b, t] = [(await bell(page).boundingBox())!, (await gear.boundingBox())!, (await title.boundingBox())!];
  expect(a.width).toBe(b.width);
  expect(a.height).toBe(b.height);
  expect(a.y).toBe(b.y);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x);
  expect(a.y + a.height / 2).toBeGreaterThan(t.y);
  expect(a.y + a.height / 2).toBeLessThan(t.y + t.height);
  // Same look as the gear: shape and background
  const look = (el: Element) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderRadius];
  expect(await bell(page).evaluate(look)).toEqual(await gear.evaluate(look));

  // Not on the other tabs, nor inside a collection opened from the home
  await nav(page, 'Rádio').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rádio' })).toBeVisible();
  await expect(bell(page)).toHaveCount(0);
  await nav(page, 'Início').click();
  await page.getByRole('button', { name: /^Ver todas as faixas de / }).first().click();
  await expect(page.getByRole('button', { name: 'Início' }).first()).toBeVisible();
  await expect(bell(page)).toHaveCount(0);
});

test('AVISOS-2 AC2 INV-NOT-01: na tela larga, sem a engrenagem no topo, o sino aparece na linha do título', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await stubApi(page, { notices: [UNREAD] });
  await page.goto('/');
  await expect(page.locator('header').getByRole('button', { name: 'Abrir ajustes' })).toHaveCount(0);
  await expect(page.locator('header').getByRole('button', { name: 'Avisos, 1 novo' })).toBeVisible();
});

for (const [total, badge, name] of [
  [1, '1', 'Avisos, 1 novo'],
  [2, '2', 'Avisos, 2 novos'],
  [9, '9', 'Avisos, 9 novos'],
  [10, '9+', 'Avisos, 10 novos']
] as const) {
  test(`AVISOS-2 AC3 INV-NOT-01: com ${total} não lidos o sino mostra ${badge} e se chama "${name}"`, async ({ page }) => {
    await stubApi(page, { notices: [...many(total), READ] });
    await page.goto('/');
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await expect(button).toHaveText(badge);
  });
}

test('AVISOS-2 AC4 INV-NOT-01: sem não lidos não há sino', async ({ page }) => {
  await stubApi(page, { notices: [READ] });
  const answered = page.waitForResponse('**/rest/v1/user_notifications*');
  await page.goto('/');
  await answered;
  await expect(page.getByRole('button', { name: 'Abrir ajustes' })).toBeVisible();
  await expect(bell(page)).toHaveCount(0);
  await expect(strip(page)).toHaveCount(0);
});

test('AVISOS-2 AC4 INV-NOT-01: sem sino enquanto a caixa carrega e quando ela fica indisponível', async ({ page }) => {
  await stubApi(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let broken = false;
  let asked = 0;
  await page.route('**/rest/v1/user_notifications*', async (route) => {
    asked += 1;
    await held;
    await route.fulfill(
      broken
        ? { status: 404, contentType: 'application/json', body: '{"message":"relation does not exist"}' }
        : { status: 200, contentType: 'application/json', body: JSON.stringify([UNREAD]) }
    );
  });
  await page.goto('/');
  // Loading
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Abrir ajustes' })).toBeVisible();
  await expect(bell(page)).toHaveCount(0);
  release();
  await expect(bell(page)).toBeVisible();
  // A later read fails: the box is unavailable and the bell goes away, even with the old unread ones in memory
  broken = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(bell(page)).toHaveCount(0);
});

test('AVISOS-2 AC5 INV-NOT-01: tocar no sino abre a tela Avisos', async ({ page }) => {
  await stubApi(page, { notices: [UNREAD] });
  await page.goto('/');
  await bell(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Avisos' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Avisos' }).getByText('Ana convidou você')).toBeVisible();
});

test('AVISOS-2 AC6 INV-NOT-02: aberta pelo sino, voltar diz "Início" e leva ao Início; pela Biblioteca, segue "Biblioteca"', async ({ page }) => {
  await stubApi(page, { notices: [UNREAD] });
  await page.goto('/');
  await bell(page).click();
  const header = page.locator('header');
  await expect(header.getByRole('button', { name: 'Biblioteca' })).toHaveCount(0);
  await header.getByRole('button', { name: 'Início' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect(nav(page, 'Início')).toHaveAttribute('aria-current', 'page');

  // The origin is forgotten: from the row of the library the way back is the library's
  await openLibrary(page);
  await page.getByRole('button', { name: /^Avisos\s+0/ }).click();
  await expect(header.getByRole('button', { name: 'Início' })).toHaveCount(0);
  await header.getByRole('button', { name: 'Biblioteca' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeVisible();
});

test('AVISOS-2 AC7 INV-NOT-02: com o sino no Início, a Biblioteca mantém a linha Avisos e a contagem', async ({ page }) => {
  await stubApi(page, { notices: [...many(2), READ] });
  await page.goto('/');
  await expect(bell(page)).toBeVisible();
  await openLibrary(page);
  await expect(page.getByRole('button', { name: /^Avisos\s+2/ })).toBeVisible();
});

test('INV-NOT-02: a linha Avisos na Biblioteca mostra só a contagem de não lidos', async ({ page }) => {
  await stubApi(page, { notices: [UNREAD, READ] });
  await page.goto('/');
  await openLibrary(page);
  await expect(page.getByRole('button', { name: /^Avisos\s+1/ })).toBeVisible();
});

test('INV-NOT-01: sem avisos, a caixa diz que não há nenhum', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  await openLibrary(page);
  await page.getByRole('button', { name: /^Avisos\s+0/ }).click();
  await expect(page.getByText('Nenhum aviso por enquanto.')).toBeVisible();
  await expect(bell(page)).toHaveCount(0);
});

test('AC4 INV-NOT-01: sem a tabela no banco, a caixa diz que está indisponível e o app segue', async ({ page }) => {
  await stubApi(page);
  // Registered after stubApi, so it answers first
  await page.route('**/rest/v1/user_notifications*', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"relation does not exist"}' })
  );
  await page.goto('/');
  await openLibrary(page);
  await page.getByRole('button', { name: /^Avisos/ }).click();
  await expect(page.getByText('Avisos indisponíveis')).toBeVisible();
  // The screen is the box itself: the menu of the library is no longer on it
  await expect(page.getByRole('button', { name: /^Avisos/ })).toBeHidden();
});
