import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { nav, stubApi, TOP_HITS } from './fixtures';

test.describe('TV e telas horizontais (paisagem)', () => {
  test('em paisagem (960x540 e 1280x720), player expandido mostra capa, controles e letra juntos dentro da tela', async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 540 });
    await stubApi(page, { lyrics: true });
    await page.goto('/');

    // Em telas widescreen, a navegação principal aparece na barra lateral
    await expect(nav(page, 'Início')).toBeVisible();
    await expect(page.locator('aside nav[aria-label="Navegação Principal"]')).toBeVisible();

    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();

    await expect(page.getByAltText(/Capa do álbum/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: TOP_HITS[0].title })).toBeVisible();

    // Controles de reprodução e letra visíveis ao mesmo tempo e dentro da viewport (sem corte embaixo)
    const playPause = page.getByRole('button', { name: /^(Pausar|Iniciar|Carregando) reprodução$/ });
    const nextBtn = page.getByRole('button', { name: 'Próxima faixa', exact: true });
    const prevBtn = page.getByRole('button', { name: 'Faixa anterior', exact: true });
    const lyricsRegion = page.getByRole('region', { name: 'Letra da música' });

    await expect(playPause).toBeVisible();
    await expect(nextBtn).toBeVisible();
    await expect(prevBtn).toBeVisible();
    await expect(lyricsRegion).toBeVisible();
    await expect(lyricsRegion.getByText('Primeira linha')).toBeVisible();

    for (const locator of [playPause, nextBtn, prevBtn]) {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y + box!.height).toBeLessThanOrEqual(540);
      expect(box!.y).toBeGreaterThanOrEqual(0);
    }

    // Também garante que em Smart TV HD (1280x720) todos os controles e letra continuam visíveis sem corte
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(playPause).toBeVisible();
    await expect(nextBtn).toBeVisible();
    await expect(lyricsRegion).toBeVisible();

    // Tecla Escape do controle remoto minimiza o player expandido
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Minimizar player expandido')).toBeHidden();
  });

  test('navegador de Smart TV ativa modo de alto desempenho (sem blur) e permite alternar em Ajustes', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      userAgent: 'Mozilla/5.0 (Linux; armv7l; Philco SmartTV) AppleWebKit/537.36 Chrome/110.0.0.0 Safari/537.36'
    });
    const page = await context.newPage();
    await stubApi(page);
    await page.goto('/');

    const root = page.locator('html');
    await expect(root).toHaveClass(/tv-perf/);

    // Ajustes permite desligar/ligar manualmente o modo TV
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: /^Aparência/ }).click();
    const group = page.getByRole('radiogroup', { name: 'Modo TV e desempenho' });
    await expect(group).toBeVisible();
    await group.getByRole('radio', { name: 'Desativado', exact: true }).click();
    await expect(root).not.toHaveClass(/tv-perf/);
    await group.getByRole('radio', { name: 'Ativado', exact: true }).click();
    await expect(root).toHaveClass(/tv-perf/);

    await context.close();
  });

  test('navegação por setas do controle remoto move o foco entre abas da barra lateral', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await stubApi(page);
    await page.goto('/');

    const homeBtn = nav(page, 'Início');
    await homeBtn.focus();
    await page.keyboard.press('ArrowDown');
    await expect(nav(page, 'Rádio')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Rádio' })).toBeVisible();
  });
});

/** What the Android TV shell appends to the WebView's user agent, read from the shell itself. */
const shellSuffix = () =>
  /USER_AGENT_SUFFIX = "([^"]*)"/.exec(readFileSync('native/android-tv/app/src/main/java/app/aurastream/tv/NavigationPolicy.java', 'utf8'))?.[1] ?? '';

/** A TV box with a model name the site does not know, as a WebView reports it: only the shell's suffix says it is a TV. */
const WEBVIEW_UA = 'Mozilla/5.0 (Linux; Android 12; Modelo X Build/ABC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Safari/537.36';

async function openTv(browser: Browser, options: { lyrics?: boolean } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, userAgent: `${WEBVIEW_UA}${shellSuffix() || ' SmartTV'}` });
  const page = await context.newPage();
  await stubApi(page, options);
  await page.goto('/');
  await expect(nav(page, 'Início')).toBeVisible();
  return { context, page };
}

/** The Android "back", as the shell sends it: true when the page used it, false when the app would be left. */
const back = (page: Page) =>
  page.evaluate(() => !window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true })));

/** OK on the remote, over an item the focus is on. */
async function ok(target: Locator) {
  await target.focus();
  await target.press('Enter');
}

const focusInside = (layer: Locator) => expect.poll(() => layer.evaluate((el) => el.contains(document.activeElement))).toBe(true);

/** Every arrow, several times: the focus never leaves the layer and is always on screen. */
async function arrowsStayIn(page: Page, layer: Locator) {
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'ArrowDown']) {
    await page.keyboard.press(key);
    expect(await layer.evaluate((el) => el.contains(document.activeElement)), `foco saiu com ${key}`).toBe(true);
    const box = await page.locator(':focus').boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(720);
  }
}

async function openPlaylist(page: Page) {
  await ok(nav(page, 'Biblioteca'));
  await ok(page.getByRole('button', { name: /^Playlists/ }));
  await ok(page.getByRole('button', { name: 'Nova playlist' }));
  await page.getByLabel('Nome da playlist').fill('Da sala');
  await page.getByLabel('Nome da playlist').press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Da sala' })).toBeVisible();
}

test.describe('TV-1: controle remoto no app de TV', () => {
  test('INV-TV-01 AC1: nos Ajustes, "voltar" fecha um nível por vez e só na primeira tela o app sai', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    await ok(page.getByRole('button', { name: 'Abrir ajustes' }));
    const settings = page.getByRole('dialog', { name: 'Ajustes' });
    await ok(settings.getByRole('button', { name: /^Aparência/ }));
    await expect(settings.getByRole('heading', { name: 'Aparência' })).toBeVisible();

    expect(await back(page)).toBe(true);
    await expect(settings.getByRole('heading', { name: 'Ajustes' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(settings).toBeHidden();
    expect(await back(page), 'primeira tela: o app sai').toBe(false);
    await context.close();
  });

  test('INV-TV-01 AC1: confirmação, folha e página da Biblioteca fecham uma de cada vez, sem apagar nada', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    await openPlaylist(page);
    await ok(page.getByRole('button', { name: 'Opções da playlist' }));
    const sheet = page.getByRole('dialog', { name: 'Opções da playlist' });
    await ok(sheet.getByRole('button', { name: 'Renomear playlist' }));
    await expect(page.getByRole('dialog', { name: 'Renomear playlist' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await ok(page.getByRole('button', { name: 'Opções da playlist' }));
    await ok(sheet.getByRole('button', { name: 'Apagar playlist' }));
    await expect(page.getByRole('alertdialog')).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Da sala' })).toBeVisible();

    await ok(page.getByRole('button', { name: 'Opções da playlist' }));
    expect(await back(page)).toBe(true);
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Da sala' })).toBeVisible();

    expect(await back(page)).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'Playlists' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeVisible();
    await context.close();
  });

  test('INV-TV-01 AC1: no player, "voltar" fecha o menu "⋯" antes e o player depois', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    await ok(page.locator('section[aria-label="Top Hits"] [role=button]').first());
    await ok(page.getByRole('button', { name: /Abrir player expandido/ }));
    await ok(page.getByRole('button', { name: 'Mais opções' }));
    await expect(page.getByRole('menu', { name: 'Mais opções' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Minimizar player expandido' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(page.getByRole('button', { name: 'Minimizar player expandido' })).toBeHidden();
    expect(await back(page)).toBe(false);
    await context.close();
  });

  test('INV-TV-01 AC1: a busca e a categoria de podcasts também são um nível', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    await ok(nav(page, 'Buscar'));
    await page.getByRole('button', { name: /^Podcasts/ }).click();
    const podcasts = page.getByTestId('podcasts-home');
    await ok(podcasts.getByRole('button', { name: /^Comédia/ }));
    await expect(podcasts.getByRole('button', { name: 'Todos os podcasts' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(podcasts.getByRole('button', { name: 'Todos os podcasts' })).toBeHidden();
    await expect(podcasts).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(podcasts).toBeHidden();

    const box = page.getByRole('searchbox').or(page.getByPlaceholder(/Artistas, músicas/)).first();
    await box.fill('rock');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: 'Cancelar' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(page.getByRole('button', { name: 'Cancelar' })).toBeHidden();
    await context.close();
  });

  test('INV-TV-02 AC2: o foco entra no que abre e volta ao item que abriu', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    const gear = page.getByRole('button', { name: 'Abrir ajustes' });
    await ok(gear);
    const settings = page.getByRole('dialog', { name: 'Ajustes' });
    await focusInside(settings);
    const appearance = settings.getByRole('button', { name: /^Aparência/ });
    await ok(appearance);
    await focusInside(settings);
    await back(page);
    await expect(appearance).toBeFocused();
    await back(page);
    await expect(gear).toBeFocused();

    // Uma página de categoria
    const seeAll = page.locator('section[aria-label="Top Hits"]').getByRole('button', { name: 'Ver todas as faixas de Top Hits' });
    await ok(seeAll);
    await expect(page.getByRole('heading', { level: 1, name: 'Top Hits' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('main, header')))).toBe(true);
    await back(page);
    await expect(seeAll).toBeFocused();
    await context.close();
  });

  test('INV-TV-03 AC3: com uma confirmação, uma folha ou um menu aberto as setas ficam dentro e o item focado aparece', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    await openPlaylist(page);
    const options = page.getByRole('button', { name: 'Opções da playlist' });
    await ok(options);
    const sheet = page.getByRole('dialog', { name: 'Opções da playlist' });
    await focusInside(sheet);
    await arrowsStayIn(page, sheet);
    await ok(sheet.getByRole('button', { name: 'Apagar playlist' }));
    const confirm = page.getByRole('alertdialog');
    await focusInside(confirm);
    await arrowsStayIn(page, confirm);
    await back(page);
    await expect(options).toBeFocused();

    await ok(nav(page, 'Início'));
    await ok(page.locator('section[aria-label="Top Hits"] [role=button]').first());
    await ok(page.getByRole('button', { name: /Abrir player expandido/ }));
    const more = page.getByRole('button', { name: 'Mais opções' });
    await ok(more);
    const menu = page.getByRole('menu', { name: 'Mais opções' });
    await focusInside(menu);
    await arrowsStayIn(page, menu);
    await back(page);
    await expect(more).toBeFocused();
    await context.close();
  });

  test('INV-TV-04 AC4: o app de TV se identifica ao site e o modo leve liga no automático', async ({ browser }) => {
    expect(shellSuffix()).not.toBe('');
    const { context, page } = await openTv(browser);
    await expect(page.locator('html')).toHaveClass(/tv-perf/);
    await context.close();
  });

  test('INV-TV-02: fora da TV, o toque não move o foco para dentro da folha', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await stubApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir ajustes' }).tap();
    const settings = page.getByRole('dialog', { name: 'Ajustes' });
    await settings.getByRole('button', { name: /^Aparência/ }).tap();
    await expect(settings.getByRole('heading', { name: 'Aparência' })).toBeVisible();
    expect(await settings.evaluate((el) => el.contains(document.activeElement))).toBe(false);
    await expect(page.locator('html')).not.toHaveAttribute('data-tv-back', /.*/);
    await context.close();
  });
});
