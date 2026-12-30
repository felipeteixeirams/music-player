import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { nav, PODCAST_SHOW, stubApi, TOP_HITS } from './fixtures';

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

/** The script the shell runs on the Android "back", read from the shell itself: true when the app stays. */
const backScript = () => {
  const java = readFileSync('native/android-tv/app/src/main/java/app/aurastream/tv/NavigationPolicy.java', 'utf8');
  const body = java.slice(java.indexOf('BACK_SCRIPT = String.join'), java.indexOf('private NavigationPolicy'));
  return (body.match(/"(?:[^"\\\n]|\\.)*"/g) ?? []).slice(1).map((line) => JSON.parse(line) as string).join('\n');
};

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

/** Answers of a catalog route that arrive late, as on a TV box: the screen shows its spinner first. */
async function slow(page: Page, param: string) {
  await page.route((url) => url.pathname === '/api/search' && url.searchParams.has(param), async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fallback();
  });
}

/** Where the focus is: the part of the screen that holds it ('body' when it is nowhere). */
const focusRegion = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest('main, header, aside')?.tagName.toLowerCase() ?? 'body');

async function openPodcasts(page: Page) {
  await ok(nav(page, 'Buscar'));
  await ok(page.getByRole('button', { name: /^Podcasts/ }));
  return page.getByTestId('podcasts-home');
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

  test('INV-TV-01 AC1 AC2: um programa aberto de uma categoria de podcasts volta para a categoria, no item que abriu', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    await page.route((url) => url.pathname === '/api/search' && url.searchParams.has('podcasts'), (route) => route.fulfill({ json: { shows: [PODCAST_SHOW] } }));
    const podcasts = await openPodcasts(page);
    await ok(podcasts.getByRole('button', { name: /^Comédia/ }));
    const show = podcasts.getByRole('button', { name: /Despertar Zen/ }).first();
    await ok(show);
    await expect(page.getByRole('heading', { level: 1, name: 'Despertar Zen' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(podcasts.getByRole('button', { name: 'Todos os podcasts' })).toBeVisible();
    await expect(show).toBeFocused();
    await context.close();
  });

  test('INV-TV-01 AC1 AC2: na busca de podcasts, o programa volta aos resultados e o "voltar" seguinte limpa a busca', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    const podcasts = await openPodcasts(page);
    const box = podcasts.getByLabel('Buscar podcasts');
    await box.fill('zen');
    const show = podcasts.getByRole('list', { name: 'Podcasts encontrados' }).getByRole('button', { name: /Despertar Zen/ });
    await ok(show);
    await expect(page.getByRole('heading', { level: 1, name: 'Despertar Zen' })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(box).toHaveValue('zen');
    await expect(show).toBeFocused();

    expect(await back(page)).toBe(true);
    await expect(podcasts).toBeVisible();
    await expect(box).toHaveValue('');
    await expect.poll(() => focusRegion(page)).toBe('main');
    expect(await back(page)).toBe(true);
    await expect(podcasts).toBeHidden();
    await context.close();
  });

  test('INV-TV-02 AC2: artista semelhante, com a página chegando depois, recebe o foco e devolve ao item na volta', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    await slow(page, 'artist');
    await ok(nav(page, 'Buscar'));
    const box = page.getByRole('searchbox').first();
    await box.fill('rock');
    await box.press('Enter');
    const artist = page.locator('section[aria-label="Artistas"] button').first();
    await ok(artist);
    await expect.poll(() => focusRegion(page)).toBe('main');
    const similar = page.locator('section[aria-label="Artistas semelhantes"] button').first();
    await ok(similar);
    await expect(page.getByRole('heading', { level: 1, name: 'Artista Parecido' })).toBeVisible();
    await expect(page.getByTestId('artist-page')).toBeVisible();
    await expect.poll(() => focusRegion(page)).toBe('main');

    expect(await back(page)).toBe(true);
    await expect(similar).toBeFocused();
    expect(await back(page)).toBe(true);
    await expect(artist).toBeFocused();

    // E dos resultados da busca principal: o foco não fica solto nem na barra lateral
    expect(await back(page)).toBe(true);
    await expect(artist).toBeHidden();
    await expect.poll(() => focusRegion(page)).toBe('main');
    await context.close();
  });

  test('INV-TV-02 AC2: um programa aberto da Biblioteca volta ao item que o abriu, não ao primeiro', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    const shows = [1, 2, 3].map((n) => ({ ...PODCAST_SHOW, id: `700${n}`, title: `Programa ${n}` }));
    await page.route((url) => url.pathname === '/api/search' && url.searchParams.has('podcasts'), (route) => route.fulfill({ json: { shows } }));
    await page.route((url) => url.pathname === '/api/search' && url.searchParams.has('podcast'), (route) => {
      const id = new URL(route.request().url()).searchParams.get('podcast');
      return route.fulfill({ json: { show: { ...shows.find((show) => show.id === id), description: '' }, episodes: [] } });
    });
    const podcasts = await openPodcasts(page);
    for (const show of shows) {
      await podcasts.getByLabel('Buscar podcasts').fill('zen');
      await ok(podcasts.getByRole('list', { name: 'Podcasts encontrados' }).getByRole('button', { name: new RegExp(show.title) }));
      await ok(page.getByRole('button', { name: 'Seguir', exact: true }));
      await expect(page.getByRole('button', { name: 'Seguindo' })).toBeVisible();
      await back(page);
    }
    await ok(nav(page, 'Biblioteca'));
    await ok(page.getByRole('button', { name: /^Podcasts/ }));
    const second = page.locator('main').getByRole('button', { name: /Programa/ }).nth(1);
    const name = (await second.textContent())!;
    await ok(second);
    await expect(page.getByRole('heading', { level: 1, name: /^Programa/ })).toBeVisible();
    expect(await back(page)).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'Podcasts' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe(name);
    await context.close();
  });

  test('INV-TV-01 AC5: na primeira tela de Rádio, Biblioteca ou Buscar, "voltar" vai ao Início e só lá o app sai', async ({ browser }) => {
    const { context, page } = await openTv(browser);
    const title = (name: string) => page.getByRole('heading', { level: 1, name });
    for (const tab of ['Rádio', 'Biblioteca', 'Buscar'] as const) {
      await ok(nav(page, tab));
      await expect(title(tab)).toBeVisible();
      expect(await page.evaluate(backScript()), `${tab}: o APK não sai`).toBe(true);
      await expect(title('Início')).toBeVisible();
      expect(await page.evaluate(backScript()), 'no Início o app sai').toBe(false);
    }
    await context.close();
  });

  test('INV-TV-01 AC5: fora da TV, Esc na primeira tela de uma aba não muda de aba', async ({ page }) => {
    await stubApi(page);
    await page.goto('/');
    await nav(page, 'Rádio').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rádio' })).toBeVisible();
    expect(await back(page)).toBe(false);
    await expect(page.getByRole('heading', { level: 1, name: 'Rádio' })).toBeVisible();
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

test.describe('TV-4: a página avisa o app de TV quando o app está pintado', () => {
  const mark = (page: Page) => page.locator('html').getAttribute('data-app-paint');

  /** Records what is on screen at the moment the page says it is painted. */
  const watchMark = (page: Page) =>
    page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (document.documentElement?.dataset.appPaint !== 'painted') return;
        observer.disconnect();
        Object.assign(window, {
          atPaint: { splash: Boolean(document.getElementById('splash')), text: document.getElementById('root')?.textContent ?? '' }
        });
      }).observe(document, { attributes: true, subtree: true, childList: true });
    });
  const atPaint = (page: Page) => page.evaluate(() => (window as unknown as { atPaint: { splash: boolean; text: string } }).atPaint);

  test('INV-TV-05 TV-4 AC1: a marca fica "pending" até o app estar na tela, já sem a abertura da página', async ({ page }) => {
    await stubApi(page);
    await watchMark(page);
    await page.route(/\/assets\/.*\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    const loaded = page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('#splash')).toBeVisible();
    expect(await mark(page)).toBe('pending');
    await loaded;
    await expect.poll(() => mark(page)).toBe('painted');
    const seen = await atPaint(page);
    expect(seen.splash).toBe(false);
    expect(seen.text).toContain('Início');
  });

  test('INV-TV-05 TV-4 AC1: a tela de login também conta como pintada', async ({ page }) => {
    await stubApi(page, { signedIn: false });
    await watchMark(page);
    await page.goto('/');
    await expect.poll(() => mark(page)).toBe('painted');
    const seen = await atPaint(page);
    expect(seen.splash).toBe(false);
    expect(seen.text).not.toBe('');
  });

  test('INV-TV-05 TV-4 AC1: a tela de erro da página também conta como pintada', async ({ page }) => {
    await stubApi(page);
    // The home reads the time of day while drawing: failing there puts the ErrorBoundary on screen
    await page.addInitScript(() => {
      Date.prototype.getHours = () => {
        throw new Error('quebra de teste');
      };
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Algo deu errado' })).toBeVisible();
    await expect.poll(() => mark(page)).toBe('painted');
  });

  test('INV-TV-05 TV-4 AC2: sem o JavaScript do app a marca fica "pending"', async ({ page }) => {
    await stubApi(page);
    await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
    await page.goto('/');
    await page.waitForTimeout(2000);
    expect(await mark(page)).toBe('pending');
  });
});

test.describe('TV-6: cursor do controle no menu lateral e nas músicas', () => {
  /** The TV box of the report: a 960x540 window with the shell's user agent. */
  async function open(browser: Browser) {
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, userAgent: `${WEBVIEW_UA}${shellSuffix()}` });
    const page = await context.newPage();
    await stubApi(page);
    await page.goto('/');
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
    return { context, page };
  }
  const item = (page: Page, name: 'Início' | 'Rádio' | 'Biblioteca' | 'Buscar' | 'Ajustes') =>
    name === 'Ajustes' ? page.locator('aside').getByRole('button', { name: 'Abrir ajustes' }) : nav(page, name);
  const look = (target: Locator) => target.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }));
  const NONE = 'rgba(0, 0, 0, 0)';
  const ACCENT = 'rgb(235, 72, 84)';
  const press = async (page: Page, key: string, times = 1) => {
    for (let i = 0; i < times; i += 1) await page.keyboard.press(key);
  };

  /** The cursor in the content: a border, whole on screen, under no header and no mini player. */
  async function cursorShown(page: Page, step: string) {
    const state = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const header = document.querySelector('header')!.getBoundingClientRect();
      const bar = document.querySelector('[data-tv-bar]')?.getBoundingClientRect();
      return {
        inMain: Boolean(el.closest('main')),
        border: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
        top: rect.top - (el.closest('main') ? Math.max(0, header.bottom) : 0),
        under: (bar && bar.height > 0 ? bar.top : window.innerHeight) - rect.bottom
      };
    });
    expect(state.inMain, `${step}: fora do conteúdo`).toBe(true);
    expect(state.border, `${step}: sem borda`).toBe(true);
    expect(state.top, `${step}: acima da tela ou sob o topo`).toBeGreaterThanOrEqual(0);
    expect(state.under, `${step}: fora da tela ou sob o mini player`).toBeGreaterThanOrEqual(0);
  }

  test('INV-TV-06 TV-6 AC1: ao abrir o app de TV o cursor está no "Início" do menu, sem apertar nada', async ({ browser }) => {
    const { context, page } = await open(browser);
    await expect(item(page, 'Início')).toBeFocused();
    expect((await look(item(page, 'Início'))).bg).toBe(ACCENT);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await context.close();
  });

  test('INV-TV-06 TV-6 AC2: o preenchimento é o cursor; a tela atual sem o cursor fica só com a cor do texto', async ({ browser }) => {
    const { context, page } = await open(browser);
    await press(page, 'ArrowDown');
    await expect(item(page, 'Rádio')).toBeFocused();
    await expect.poll(async () => (await look(item(page, 'Rádio'))).bg).toBe(ACCENT);
    await expect.poll(async () => look(item(page, 'Início'))).toEqual({ bg: NONE, color: ACCENT });
    await context.close();
  });

  test('INV-TV-07 TV-6 AC3: cima e baixo andam no menu até Ajustes, sem trocar de tela nem rolar; OK abre', async ({ browser }) => {
    const { context, page } = await open(browser);
    await item(page, 'Início').focus();
    for (const name of ['Rádio', 'Biblioteca', 'Buscar', 'Ajustes', 'Ajustes'] as const) {
      await press(page, 'ArrowDown');
      await expect(item(page, name)).toBeFocused();
    }
    for (const name of ['Buscar', 'Biblioteca', 'Rádio', 'Início', 'Início'] as const) {
      await press(page, 'ArrowUp');
      await expect(item(page, name)).toBeFocused();
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await press(page, 'ArrowDown');
    await press(page, 'Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Rádio' })).toBeVisible();
    await expect(item(page, 'Rádio')).toBeFocused();
    await context.close();
  });

  test('INV-TV-07 TV-6 AC4: direita entra no conteúdo e esquerda volta ao item da tela atual, não ao mais próximo', async ({ browser }) => {
    const { context, page } = await open(browser);
    await item(page, 'Início').focus();
    await press(page, 'ArrowRight');
    await cursorShown(page, 'direita');
    // Far down the page the nearest menu item is "Ajustes"
    await press(page, 'ArrowDown', 7);
    await cursorShown(page, 'baixo');
    await press(page, 'ArrowLeft', 1);
    for (let i = 0; i < 6 && (await focusRegion(page)) === 'main'; i += 1) await press(page, 'ArrowLeft');
    await expect(item(page, 'Início')).toBeFocused();
    await press(page, 'ArrowRight');
    await cursorShown(page, 'direita de novo');
    await context.close();
  });

  test('INV-TV-08 TV-6 AC5: no conteúdo o cursor é a borda, sempre na tela e livre do mini player', async ({ browser }) => {
    const { context, page } = await open(browser);
    await item(page, 'Início').focus();
    await press(page, 'ArrowRight');
    await ok(page.locator('section[aria-label="Top Hits"] [role=button]').first());
    await expect(page.locator('[data-tv-bar]')).toBeVisible();
    await expect(async () => cursorShown(page, 'ao aparecer o mini player')).toPass({ timeout: 3000 });
    for (let i = 0; i < 16; i += 1) {
      await press(page, 'ArrowDown');
      // The mini player is reached only after the last row
      if ((await focusRegion(page)) !== 'main') break;
      await cursorShown(page, `baixo ${i + 1}`);
      // The song, not the small button inside its card or row
      expect(await page.evaluate(() => Boolean(document.activeElement?.parentElement?.closest('[role="button"]'))), `baixo ${i + 1}: num botão dentro da música`).toBe(false);
    }
    await context.close();
  });

  test('INV-TV-09 TV-6 AC6: quando o "voltar" leva ao Início, o cursor vai para o "Início" do menu', async ({ browser }) => {
    const { context, page } = await open(browser);
    for (const tab of ['Rádio', 'Biblioteca', 'Buscar'] as const) {
      await ok(item(page, tab));
      await expect(page.getByRole('heading', { level: 1, name: tab })).toBeVisible();
      expect(await back(page)).toBe(true);
      await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
      await expect(item(page, 'Início')).toBeFocused();
    }
    await context.close();
  });

  test('INV-TV-07 TV-6 AC3: no computador, a primeira seta vai ao menu; com mouse nada muda', async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 540 });
    await stubApi(page);
    await page.goto('/');
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    expect(await look(item(page, 'Início'))).toEqual({ bg: ACCENT, color: 'rgb(255, 255, 255)' });

    await press(page, 'ArrowDown');
    await expect(item(page, 'Início')).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await press(page, 'ArrowDown');
    await expect(item(page, 'Rádio')).toBeFocused();

    // Back to the mouse: the current screen is filled again
    await page.locator('header').click();
    await expect.poll(async () => look(item(page, 'Início'))).toEqual({ bg: ACCENT, color: 'rgb(255, 255, 255)' });
  });

  /** 20 notices: a screen taller than the window with nothing to focus below the way back. */
  const NOTICES = Array.from({ length: 20 }, (_, i) => ({
    id: `n${i}`,
    kind: 'invite',
    payload: { from: `Pessoa ${i + 1}`, playlist: 'Da sala' },
    created_at: new Date(Date.UTC(2026, 11, 20, 12, 0, 20 - i)).toISOString(),
    read_at: null
  }));

  /** `tv`: the TV box; otherwise a computer of the same size, with its keyboard. */
  async function openWith(browser: Browser, tv: boolean, options: Parameters<typeof stubApi>[1] = {}) {
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, ...(tv ? { userAgent: `${WEBVIEW_UA}${shellSuffix()}` } : {}) });
    const page = await context.newPage();
    await stubApi(page, options);
    await page.goto('/');
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
    return { context, page };
  }

  for (const [where, tv] of [['na TV', true], ['no computador, com teclado', false]] as const) {
    for (const music of [false, true]) {
      test(`INV-TV-08 TV-6 AC5: ${where}, uma tela longa sem itens se lê até o fim com as setas${music ? ', com música tocando' : ''}`, async ({ browser }) => {
        const { context, page } = await openWith(browser, tv, { notices: NOTICES });
        if (music) await ok(page.locator('section[aria-label="Top Hits"] [role=button]').first());
        await ok(item(page, 'Biblioteca'));
        await ok(page.locator('main').getByRole('button', { name: /^Avisos/ }));
        const rows = page.getByRole('list', { name: 'Avisos' }).getByRole('listitem');
        await expect(rows).toHaveCount(20);
        await item(page, 'Biblioteca').focus();
        await press(page, 'ArrowRight');
        const wayBack = page.locator('header').getByRole('button', { name: 'Biblioteca' });
        await expect(wayBack).toBeFocused();

        await press(page, 'ArrowDown', 25);
        await expect(rows.last()).toBeInViewport({ ratio: 1 });

        // The cursor comes back: up scrolls until it is on screen again, and left goes to the menu from anywhere
        await press(page, 'ArrowUp', 25);
        await expect(wayBack).toBeInViewport({ ratio: 1 });
        await press(page, 'ArrowDown', 6);
        await press(page, 'ArrowLeft');
        await expect(item(page, 'Biblioteca')).toBeFocused();
        await context.close();
      });
    }
  }

  test('INV-TV-08 TV-6 AC5: o feed que chega depois recria os cartões e o cursor continua no conteúdo', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, userAgent: `${WEBVIEW_UA}${shellSuffix()}` });
    const page = await context.newPage();
    await stubApi(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route((url) => url.pathname === '/api/feed', async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto('/');
    await expect(item(page, 'Início')).toBeFocused();
    await press(page, 'ArrowRight');
    const card = page.getByTestId('home-create-ai');
    await expect(card).toBeFocused();
    const row = await card.evaluate((el) => (el.parentElement!.dataset.old = 'yes'));
    expect(row).toBe('yes');
    release();
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
    await expect(page.locator('[data-old]'), 'a fileira foi recriada').toHaveCount(0);
    await expect(async () => cursorShown(page, 'depois do feed')).toPass({ timeout: 3000 });
    await expect(card).toBeFocused();
    await context.close();
  });

  test('INV-TV-08 TV-6 AC5: "Tocadas recentemente" entrando acima não esconde o cartão com o cursor', async ({ browser }) => {
    const { context, page } = await openWith(browser, true, { shortTracks: true });
    const first = page.locator('section[aria-label="Top Hits"] [role=button]').first();
    await item(page, 'Início').focus();
    await press(page, 'ArrowRight');
    await ok(first);
    await expect(page.locator('section[aria-label="Tocadas recentemente"]')).toBeVisible({ timeout: 15000 });
    await expect(first).toBeFocused();
    await expect(async () => cursorShown(page, 'com as tocadas recentemente')).toPass({ timeout: 3000 });
    await context.close();
  });

  test('INV-TV-09 TV-6 AC6: dos Avisos abertos pelo sino, voltar leva o cursor ao "Início" do menu, não ao sino', async ({ browser }) => {
    const { context, page } = await openWith(browser, true, { notices: NOTICES.slice(0, 1) });
    const bell = page.getByRole('button', { name: /^Avisos, \d+ novos?$/ });
    for (const way of ['controle', 'botão da tela'] as const) {
      // Read notices leave no bell: a new load brings them back unread
      if (way !== 'controle') await page.reload();
      await ok(bell);
      await expect(page.getByRole('heading', { level: 1, name: 'Avisos' })).toBeVisible();
      if (way === 'controle') expect(await back(page)).toBe(true);
      else await ok(page.locator('header').getByRole('button', { name: 'Início' }));
      await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
      await expect(item(page, 'Início'), way).toBeFocused();
    }
    await context.close();
  });

  test('INV-TV-08 TV-6 AC5: no computador, "Cancelar" num diálogo devolve o cursor ao item que abriu, sem rolar a página', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await stubApi(page);
    await page.addInitScript((playlists) => {
      if (localStorage.getItem('legacy-seeded')) return;
      localStorage.setItem('legacy-seeded', '1');
      localStorage.setItem('aurastream_playlists', playlists);
    }, JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `Lista ${i + 1}`, createdAt: i, tracks: [] }))));
    await page.goto('/');
    await ok(item(page, 'Biblioteca'));
    await ok(page.getByRole('button', { name: /^Playlists/ }));
    await expect(page.getByRole('button', { name: /Lista 20/ })).toBeVisible();
    // The keyboard is in use
    await item(page, 'Biblioteca').focus();
    await press(page, 'ArrowRight');
    const opener = page.getByRole('button', { name: 'Nova playlist' });
    await ok(opener);
    const dialog = page.getByRole('dialog', { name: 'Nova playlist' });
    await expect(dialog.getByLabel('Nome da playlist')).toBeFocused();
    await press(page, 'Tab');
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    const before = await page.evaluate(() => window.scrollY);
    await press(page, 'Enter');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await page.evaluate(() => window.scrollY), 'a página rolou').toBe(before);
  });
});
