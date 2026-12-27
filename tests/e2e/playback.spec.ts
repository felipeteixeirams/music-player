import { expect, test, type Page } from '@playwright/test';
import { fakeYouTube, loadedVideo, silentClip, stubApi, TOP_HITS } from './fixtures';

const FIRST = 'AAAAAAAAAAA';
const topHit = (page: Page) => page.locator('section[aria-label="Top Hits"] [role=button]').first();
const miniPlay = (page: Page) => page.getByRole('button', { name: /^(Pausar|Reproduzir|Carregando) música$/ });

async function openApp(page: Page, options: Parameters<typeof stubApi>[1]) {
  // The hidden YouTube player loads a blank page here: it never plays, like an iPhone that refuses to start it
  await page.route(/youtube\.com|ytimg\.com|googlevideo\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '' }));
  await stubApi(page, options);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
}

test('INV-PLAY-01: com a página rolada e a barra recolhida, o aviso de "o iPhone não deixou começar" continua aparecendo', async ({ page }) => {
  await openApp(page, { videoIds: [FIRST] });
  await topHit(page).click();
  await expect(page.getByRole('button', { name: 'Carregando música' })).toBeVisible();
  // Scrolling down collapses the bottom bar; with something playing that bar used to hide the notice
  await page.evaluate(() => {
    document.body.style.minHeight = '4000px';
  });
  // Scrolled the way a finger does it: small steps going down
  await page.mouse.move(200, 400);
  for (let i = 0; i < 6; i += 1) await page.mouse.wheel(0, 300);
  await expect(page.getByRole('button', { name: 'Mostrar a navegação' })).toBeVisible();
  await expect(page.getByText(/não deixou a música começar sozinha/).first()).toBeVisible({ timeout: 20_000 });
});

test('INV-PLAY-01: a faixa completa que o navegador não deixa começar sozinha não finge que toca: avisa e o ▶ resolve', async ({ page }) => {
  await openApp(page, { videoIds: [FIRST] });
  await topHit(page).click();
  // Until the sound starts the button says "loading", not "playing"
  await expect(page.getByRole('button', { name: 'Carregando música' })).toBeVisible();

  // Seconds of silence: the screen admits it, and shows ▶ so the next tap (allowed by the browser) can start it
  await expect(page.getByText(/não deixou a música começar sozinha/).first()).toBeVisible({ timeout: 12_000 });
  await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');

  // The tap on ▶ takes the notice away at once and asks the player to play (loading again until sound)
  await miniPlay(page).click();
  await expect(page.getByText(/não deixou a música começar sozinha/)).toHaveCount(0);
  await expect(miniPlay(page)).toHaveAccessibleName('Carregando música');
});

test('INV-PLAY-07: faixa nova não toca a prévia como ponte: o botão mostra carregamento e a faixa completa começa pelo player do YouTube', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST], previewUrl: silentClip(20) });
  // The search for a track nobody played yet takes a while
  await page.route('**/api/resolve?*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ videoIds: [FIRST] }) });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await topHit(page).click();

  // While the video is searched and the player starts: loading (a ring), no text, no preview
  const button = page.getByRole('button', { name: 'Carregando música' });
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await expect(button.locator('[data-state="loading"]')).toHaveCount(1);

  // The full track starts: the same button now says "playing"
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('button [data-state="playing"]').first()).toBeAttached();

  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  const log = page.getByTestId('playback-log');
  await expect(log).toContainText('começou a tocar (player do YouTube)');
  await expect(log).not.toContainText('áudio do navegador');
});

test('INV-PLAY-08: o player do YouTube é criado no toque, antes de o vídeo ser conhecido, e as faixas seguintes reaproveitam o mesmo', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.route('**/api/resolve?*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ videoIds: [FIRST] }) });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();

  await topHit(page).click();
  // The frame exists by the tap (made at rest or by the tap itself); the search (1.2 s) is still running and no video was asked for yet
  await expect(page.locator('iframe[src*="youtube.com/embed"]')).toHaveCount(1);
  expect(await page.evaluate(() => (window as any).__yt?.loads ?? [])).toEqual([]);

  // The video is loaded into that frame once it is known
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loads)).toEqual([FIRST]);

  await page.locator('section[aria-label="Top Hits"] [role=button]').nth(1).click();
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loads.length)).toBe(2);
  expect(await page.evaluate(() => (window as any).__yt.created)).toBe(1);
  await expect(page.locator('iframe[src*="youtube.com/embed"]')).toHaveCount(1);
});

test('INV-PLAY-08: tocar uma rádio também cria o player do YouTube no toque, antes de as faixas da estação chegarem', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.route('**/api/radio?id=*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await page.locator('nav[aria-label="Navegação Principal"] button[aria-label="Rádio"]').click();

  await page.getByRole('button', { name: 'Tocar a rádio Estação Pop' }).click();
  // The tap made the frame; the station's tracks are still on their way
  await expect(page.locator('iframe[src*="youtube.com/embed"]')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loads)).toEqual([FIRST]);
});

test('INV-PLAY-10: o player fica pronto antes do toque, sem tocar nada; no toque de uma faixa nova ele é liberado com o vídeo-reserva mudo e o vídeo real, achado depois, entra no mesmo player com som', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST], previewUrl: silentClip(20) });
  await page.route('**/api/resolve?*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ videoIds: [FIRST] }) });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  // At rest the frame is made and gets ready, with no tap and nothing playing
  await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).__yt.log)).toEqual([]);

  await topHit(page).click();
  // In the tap itself the frame is released (the reserve video plays muted); the real video is still being searched
  await expect(page.getByRole('button', { name: 'Carregando música' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__yt.log)).toEqual(['mute', 'play']);
  // The real video loads into the same frame and the sound comes back
  await expect.poll(() => page.evaluate(() => (window as any).__yt.log.slice(2, 4))).toEqual([`load:${FIRST}`, 'unmute']);
  expect(await page.evaluate(() => (window as any).__yt.created)).toBe(1);
});

test('INV-PLAY-10: uma faixa de vídeo já conhecido carrega no toque, sem vídeo-reserva', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST], cachedVideos: { [TOP_HITS[0].id]: [FIRST] }, lookups: [] });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
  await page.waitForTimeout(800);
  await topHit(page).click();
  await expect.poll(() => page.evaluate(() => (window as any).__yt.log[0])).toBe(`load:${FIRST}`);
  expect(await page.evaluate(() => (window as any).__yt.log)).not.toContain('mute');
});

test('INV-PLAY-10: o player é criado assim que o app abre, sem esperar: um toque logo depois da abertura já o encontra', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.goto('/');
  // Not after a pause of seconds: a tap one second after launch (seen on a device) must find the frame already made
  await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 1500 }).toBe(1);
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  await expect(page.getByTestId('playback-log')).toContainText(/player do YouTube criado ao abrir o app \(\d+ ms depois de a página abrir\)/);
});

test('INV-PLAY-10: o player é liberado de novo em todo toque de faixa nova com o player parado, não só no primeiro da sessão', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.route('**/api/resolve?*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ videoIds: [FIRST] }) });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
  const muted = () => page.evaluate(() => (window as any).__yt.log.filter((entry: string) => entry === 'mute').length);

  await topHit(page).click();
  await expect.poll(muted).toBe(1);
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loads.length)).toBe(1);

  // The track plays; the person pauses it. The frame is no longer playing: the next new track must release it again
  await page.getByRole('button', { name: 'Pausar música' }).first().click();
  await page.locator('section[aria-label="Top Hits"] [role=button]').nth(1).click();
  await expect.poll(muted, { timeout: 8000 }).toBe(2);
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loads.length)).toBe(2);
});

test('INV-PLAY-20: pausar e tocar de novo retoma a mesma faixa no mesmo vídeo, com som, sem vídeo-reserva e sem avançar para a próxima (o clipe mudo do toque não conta como fim de faixa)', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
  await topHit(page).click();
  await expect(page.getByRole('button', { name: 'Pausar música' }).first()).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loads.length)).toBe(1);
  const title = await page.getByRole('button', { name: /Abrir player expandido/ }).textContent();

  await miniPlay(page).click();
  await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
  const before = await page.evaluate(() => (window as any).__yt.log.length);
  await miniPlay(page).click();
  await expect(miniPlay(page)).toHaveAccessibleName('Pausar música');
  await page.waitForTimeout(1500);

  const after = await page.evaluate(() => (window as any).__yt.log.slice(0));
  // Resuming asks the player to play, and nothing else: no mute, no new video
  expect(after.slice(before)).toEqual(['play']);
  expect(await page.evaluate(() => (window as any).__yt.loads.length)).toBe(1);
  expect(await page.getByRole('button', { name: /Abrir player expandido/ }).textContent()).toBe(title);
});

test('o tempo da faixa não fica com a duração do vídeo-reserva: a barra segue a duração real do player', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__ytStaleLength = true;
  });
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await topHit(page).click();
  await expect(page.getByRole('button', { name: /Abrir player expandido/ })).toBeVisible();
  await page.getByRole('button', { name: /Abrir player expandido/ }).click();
  // Right after the load the player answers 0:19; a moment later its own length, 3:00, replaces it
  await expect(page.getByText(/^-0[23]:\d\d$/)).toBeVisible({ timeout: 6000 });
  await expect(page.getByText('-00:00')).toHaveCount(0);
});

test('INV-PLAY-11: a prévia, que só toca quando não há faixa completa, se for recusada pelo navegador aparece no relatório', async ({ page }) => {
  await fakeYouTube(page);
  // No video found for the track: the preview is the fallback
  await stubApi(page, { videoIds: [], previewUrl: silentClip(20) });
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      // The real preview is refused (as the iPhone does outside a tap); the tiny unlock clip is not
      if (this.src.length > 5000) return Promise.reject(new DOMException('refused', 'NotAllowedError'));
      return original.call(this);
    };
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await topHit(page).click();

  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  await expect(page.getByTestId('playback-log')).toContainText('a prévia foi recusada pelo navegador (NotAllowedError)');
});

test('INV-PLAY-12: uma rádio ao vivo que demora 7 s a começar toca sem o aviso de "o iPhone não deixou"', async ({ page }) => {
  await stubApi(page);
  await page.route('https://stream.example/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 7000));
    await route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(silentClip(20).split(',')[1], 'base64') });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await page.locator('nav[aria-label="Navegação Principal"] button[aria-label="Rádio"]').click();
  await page.getByRole('region', { name: 'Mais rádios ao vivo' }).getByRole('button', { name: 'Rock' }).click();
  await page.getByRole('button', { name: 'Ouvir Rádio rock Teste ao vivo' }).click();

  // Past the 6 s of an ordinary track: still waiting, no notice
  await page.waitForTimeout(6500);
  await expect(page.getByText(/não deixou a música começar sozinha/)).toHaveCount(0);

  // The stream starts at 7 s: playing, and still no notice
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  await expect(page.getByTestId('playback-log')).toContainText('começou a tocar (áudio do navegador)', { timeout: 10_000 });
  await expect(page.getByTestId('playback-log')).not.toContainText('sem som');
});

test('INV-PREV-03: uma prévia com o link vencido pede um link novo e toca, sem aviso nem segundo toque', async ({ page }) => {
  await fakeYouTube(page);
  const requests = await stubApi(page, { stalePreview: true });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await topHit(page).click();
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible();
  await expect.poll(() => requests.filter((r) => r.startsWith('/api/search?preview=')).length).toBe(1);

  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  const log = page.getByTestId('playback-log');
  await expect(log).toContainText('o link da prévia tinha vencido: pedi um novo');
  await expect(log).toContainText('começou a tocar (áudio do navegador)');
  await expect(log).not.toContainText('a prévia foi recusada');
});

test('INV-PLAY-09: se o navegador não deixa a faixa completa começar (sem prévia), o app tenta de novo sozinho, sem botão nem aviso de ação', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.addInitScript(() => { (window as any).__ytMode = 'blocked'; });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await topHit(page).click();

  // Blocked: the player is asked again by itself
  await expect.poll(() => page.evaluate(() => (window as any).__yt?.plays ?? 0), { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('button', { name: 'Ouvir completa' })).toHaveCount(0);

  // The browser lets it through (the next try works): the track starts without any tap
  await page.evaluate(() => { (window as any).__ytAllow = true; });
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  await expect(page.getByTestId('playback-log')).toContainText('começou a tocar (player do YouTube)', { timeout: 10_000 });
});

test('tocar outra faixa enquanto a anterior ainda renova o link da prévia não vira "recusada pelo navegador" nem pausa a faixa nova', async ({ page }) => {
  await stubApi(page, { stalePreview: true });
  // The renewal of an expired address takes a second: the second tap comes while the first still waits for it
  await page.route('**/api/search?preview=*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.fallback();
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await topHit(page).click();
  await page.waitForTimeout(300);
  await page.locator('section[aria-label="Top Hits"] [role=button]').nth(1).click();

  await page.waitForTimeout(3500);
  await expect(miniPlay(page)).toHaveAccessibleName('Pausar música');
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  const log = page.getByTestId('playback-log');
  await expect(log).toContainText('começou a tocar (áudio do navegador)');
  await expect(log).not.toContainText('recusada pelo navegador');
});

test('a prévia toca no primeiro toque, sem aviso nem segundo toque', async ({ page }) => {
  await openApp(page, { previewUrl: silentClip(8) });
  await topHit(page).click();
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(page.getByText(/não deixou a música começar sozinha/)).toHaveCount(0);
  await expect(miniPlay(page)).toHaveAccessibleName('Pausar música');
});

test('o diagnóstico de reprodução conta o que aconteceu, nos Ajustes', async ({ page }) => {
  await openApp(page, { previewUrl: silentClip(8) });
  await topHit(page).click();
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible();
  await expect.poll(async () => (await page.evaluate(() => document.title)).length).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  // The report opens with the build and whether this is the installed app or a browser tab
  await expect(page.getByTestId('playback-environment')).toContainText(/versão .+ · NAVEGADOR · /);
  // And how many frames were late in the first minute after the app opened (performance audit, item 6)
  await expect(page.getByTestId('playback-stalls')).toContainText('travadas (quadros acima de 50 ms) no 1º minuto');
  const log = page.getByTestId('playback-log');
  await expect(log).toContainText('toque em "Primeira Faixa"');
  await expect(log).toContainText('começou a tocar (áudio do navegador)');
});

test('INV-PLAY-05: sair do app e voltar com a prévia tocando não pausa a faixa nem avisa nada', async ({ page }) => {
  await openApp(page, { previewUrl: silentClip(12) });
  await topHit(page).click();
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible();

  const setVisibility = (state: 'hidden' | 'visible') =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  await page.waitForTimeout(1200);
  await setVisibility('visible');
  await page.waitForTimeout(2200);

  await expect(miniPlay(page)).toHaveAccessibleName('Pausar música');
  await expect(page.getByText(/pausou a faixa completa ao sair do app/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  await expect(page.getByTestId('playback-log')).toContainText('app em segundo plano (tocando');
});

test('INV-PLAY-21: uma duração do player muito menor que a do catálogo não vai para a barra: ela segue a do catálogo e o diagnóstico registra', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__ytBogusLength = true;
  });
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await topHit(page).click();
  await page.getByRole('button', { name: /Abrir player expandido/ }).click();
  // After a couple of seconds the player starts answering "the time played so far" as the length
  await page.waitForTimeout(3500);
  await expect(page.getByText('-00:00')).toHaveCount(0);
  await expect(page.getByText(/^-0[23]:\d\d$/)).toBeVisible();
  await page.getByRole('button', { name: 'Minimizar player expandido' }).click();
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  await expect(page.getByTestId('playback-log')).toContainText(/duração do player ignorada|barra com a duração do catálogo/);
});

test.describe('erros do player do YouTube', () => {
  const SECOND = 'BBBBBBBBBBB';

  async function playWithErrors(page: Page, errors: Record<string, { code: number; once?: boolean }>, reports: string[]) {
    await page.addInitScript((value) => {
      (window as any).__ytErrors = value;
    }, errors);
    await fakeYouTube(page);
    await stubApi(page, { videoIds: [FIRST, SECOND], reports, avoids: [] });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
    await topHit(page).click();
  }

  const diagnostics = async (page: Page) => {
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
    await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
    return page.getByTestId('playback-log');
  };

  test('INV-PLAY-27: vídeo que não pode ser incorporado (erro 150) é denunciado, passa para a próxima versão e o Diagnóstico diz o motivo', async ({ page }) => {
    const reports: string[] = [];
    await playWithErrors(page, { [FIRST]: { code: 150 } }, reports);
    await expect.poll(() => loadedVideo(page)).toBe(SECOND);
    expect(reports).toEqual([FIRST]);
    const log = await diagnostics(page);
    await expect(log).toContainText(`o YouTube recusou o vídeo ${FIRST}: erro 150 — o dono do vídeo não permite incorporá-lo`);
    await expect(log).toContainText('próxima versão (2 de 2)');
  });

  test('INV-PLAY-27: erro passageiro do player (5) tenta o mesmo vídeo de novo, sem denunciá-lo', async ({ page }) => {
    const reports: string[] = [];
    await playWithErrors(page, { [FIRST]: { code: 5, once: true } }, reports);
    await expect.poll(() => page.evaluate(() => (window as any).__yt.loads.filter((id: string) => id === 'AAAAAAAAAAA').length)).toBe(2);
    expect(reports).toEqual([]);
    expect(await loadedVideo(page)).toBe(FIRST);
    await expect(await diagnostics(page)).toContainText('tentando o mesmo vídeo mais uma vez');
  });
});

test.describe('"Não é esta música"', () => {
  const SECOND = 'BBBBBBBBBBB';
  const OTHER = 'CCCCCCCCCCC';

  async function playAndExpand(page: Page, options: Parameters<typeof stubApi>[1]) {
    await fakeYouTube(page);
    await stubApi(page, options);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
    await topHit(page).click();
    await expect.poll(() => loadedVideo(page)).toBe(options?.videoIds?.[0]);
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();
  }

  test('INV-PLAY-22: com uma só versão, o app denuncia o vídeo, procura de novo sem ele e toca o novo', async ({ page }) => {
    const reports: string[] = [];
    const avoids: string[] = [];
    await playAndExpand(page, { videoIds: [FIRST], otherVideoIds: [OTHER], reports, avoids });
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('menuitem', { name: 'Não é esta música' }).click();
    await expect.poll(() => loadedVideo(page)).toBe(OTHER);
    expect(reports).toEqual([FIRST]);
    expect(avoids).toEqual([FIRST]);
  });

  test('INV-PLAY-22: havendo outra versão já conhecida, toca a seguinte sem nova busca', async ({ page }) => {
    const reports: string[] = [];
    const avoids: string[] = [];
    await playAndExpand(page, { videoIds: [FIRST, SECOND], reports, avoids });
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('menuitem', { name: 'Não é esta música' }).click();
    await expect.poll(() => loadedVideo(page)).toBe(SECOND);
    expect(reports).toEqual([FIRST]);
    expect(avoids).toEqual([]);
  });

  test('INV-PLAY-22: sem outra versão a faixa segue tocando e o app avisa', async ({ page }) => {
    const loads = () => page.evaluate(() => (window as any).__yt.loads.length);
    await playAndExpand(page, { videoIds: [FIRST], otherVideoIds: [], reports: [], avoids: [] });
    const before = await loads();
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('menuitem', { name: 'Não é esta música' }).click();
    await expect(page.getByText('Não encontrei outra versão desta faixa.').first()).toBeVisible();
    expect(await loads()).toBe(before);
  });
});

test('INV-PLAY-24: ao sair do app e voltar, o Diagnóstico mostra o que o player do YouTube fazia e quando ele mudou de estado', async ({ page }) => {
  await fakeYouTube(page);
  await stubApi(page, { videoIds: [FIRST] });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
  await topHit(page).click();
  await expect.poll(() => loadedVideo(page)).toBe(FIRST);
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 10_000 });
  // The button shows before the player reports it is playing: the log says "tocando" only after that report
  await expect.poll(() => page.evaluate(() => (window as any).__ytPlayer?.state), { timeout: 8000 }).toBe(1);

  const setVisibility = (state: 'hidden' | 'visible') =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  // While the app is away the system pauses the video
  await page.evaluate(() => (window as any).__ytPlayer.set(2));
  await page.waitForTimeout(1100);
  await setVisibility('visible');

  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
  await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
  const log = page.getByTestId('playback-log');
  await expect(log).toContainText(/player do YouTube ao sair do app: tocando em \d+ s/);
  await expect(log).toContainText(/player do YouTube mudou para pausado \d+ s depois de o app sair/);
  await expect(log).toContainText(/player do YouTube ao voltar \(fora \d+ s\): pausado em \d+ s/);
});

test.describe('retomar a faixa completa ao voltar ao app', () => {
  // The clock of the app can be pushed ahead, to be "away" for minutes without waiting
  async function playFullTrack(page: Page, options: Parameters<typeof stubApi>[1] = {}, beforeTap?: () => Promise<unknown>) {
    await page.addInitScript(() => {
      const realNow = Date.now.bind(Date);
      Date.now = () => realNow() + ((window as any).__skew ?? 0);
    });
    await fakeYouTube(page);
    await stubApi(page, { videoIds: [FIRST], ...options });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__yt?.created ?? 0), { timeout: 8000 }).toBe(1);
    await beforeTap?.();
    await topHit(page).click();
    await expect.poll(() => loadedVideo(page)).toBe(FIRST);
    await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__ytPlayer.getCurrentTime()), { timeout: 10_000 }).toBeGreaterThan(3.5);
  }

  const setVisibility = (page: Page, state: 'hidden' | 'visible') =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);

  /** Leaves the app, the system pauses the video, `seconds` go by and the app comes back. Returns where it stopped. */
  async function awayWithSystemPause(page: Page, seconds: number): Promise<number> {
    await setVisibility(page, 'hidden');
    const stoppedAt: number = await page.evaluate(() => {
      const player = (window as any).__ytPlayer;
      player.set(2);
      return player.getCurrentTime();
    });
    await page.evaluate((ms) => { (window as any).__skew = ((window as any).__skew ?? 0) + ms; }, seconds * 1000);
    await setVisibility(page, 'visible');
    return stoppedAt;
  }

  const plays = (page: Page) => page.evaluate(() => (window as any).__yt.plays as number);
  const notice = (page: Page) => page.getByText(/pausou a faixa completa ao sair do app/);
  const openLog = async (page: Page) => {
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
    await page.getByRole('button', { name: 'Diagnóstico de reprodução' }).click();
    return page.getByTestId('playback-log');
  };

  test('INV-PLAY-29 AC1 AC5: até 10 minutos fora, a faixa completa que o sistema pausou volta sozinha, do ponto em que parou, sem aviso', async ({ page }) => {
    await playFullTrack(page);
    await setVisibility(page, 'hidden');
    // The system pauses it and the player forgets where it was
    const stoppedAt: number = await page.evaluate(() => {
      const player = (window as any).__ytPlayer;
      player.set(2);
      const at = player.getCurrentTime();
      player.base = 0;
      (window as any).__skew = 599_000;
      return at;
    });
    const before = await plays(page);
    await setVisibility(page, 'visible');

    await expect.poll(() => plays(page), { timeout: 8000 }).toBeGreaterThan(before);
    await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 8000 });
    expect(await page.evaluate(() => (window as any).__ytPlayer.getCurrentTime())).toBeGreaterThanOrEqual(stoppedAt - 0.5);
    expect(await page.evaluate(() => (window as any).__yt.loads.length)).toBe(1);
    await expect(notice(page)).toHaveCount(0);
    const log = await openLog(page);
    await expect(log).toContainText(/retomada automática: tentando \(fora 599 s, do ponto \d+ s\)/);
    await expect(log).toContainText(/retomada automática: deu certo/);
  });

  test('INV-PLAY-29 INV-PLAY-01 AC2 AC5: se a retomada não produz som, o botão volta a ▶ com o aviso, sem nunca dizer "tocando"', async ({ page }) => {
    await playFullTrack(page);
    // The player answers "playing" and is paused again at once: its clock never moves
    await page.evaluate(() => {
      const player = (window as any).__ytPlayer;
      player.playVideo = () => { (window as any).__yt.plays += 1; player.set(1); player.set(2); };
    });
    await awayWithSystemPause(page, 60);

    await expect(page.getByRole('button', { name: 'Carregando música' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: 'Pausar música' })).toHaveCount(0);
    await expect(notice(page).first()).toBeVisible({ timeout: 10_000 });
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    await expect(await openLog(page)).toContainText(/retomada automática: sem som/);
  });

  test('INV-PLAY-29 AC3: mais de 10 minutos fora, nada é retomado sozinho: fica o aviso com o ▶', async ({ page }) => {
    await playFullTrack(page);
    const before = await plays(page);
    await awayWithSystemPause(page, 601);
    await expect(notice(page).first()).toBeVisible({ timeout: 6000 });
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    await page.waitForTimeout(2000);
    expect(await plays(page)).toBe(before);
    await expect(await openLog(page)).toContainText(/retomada automática: não tentada \(fora 601 s, mais de 10 minutos\)/);
  });

  test('INV-PLAY-29 AC3 AC8: sair de novo antes de a retomada se resolver não zera os 10 minutos, que contam da primeira saída', async ({ page }) => {
    await playFullTrack(page);
    const before = await plays(page);
    await awayWithSystemPause(page, 540);
    // Out again at once, before the app looks at the clock
    await awayWithSystemPause(page, 540);
    await expect(notice(page).first()).toBeVisible({ timeout: 6000 });
    expect(await plays(page)).toBe(before);
  });

  test('INV-PLAY-29 AC4: faixa que já estava pausada ao sair não começa a tocar na volta', async ({ page }) => {
    await playFullTrack(page);
    await miniPlay(page).click();
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    const before = await plays(page);
    await awayWithSystemPause(page, 30);
    await page.waitForTimeout(3000);
    expect(await plays(page)).toBe(before);
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    await expect(notice(page)).toHaveCount(0);
  });

  test('INV-PLAY-29 AC2: um toque em pausar durante a tentativa cancela a retomada', async ({ page }) => {
    await playFullTrack(page);
    await page.evaluate(() => {
      (window as any).__ytMode = 'blocked';
    });
    await awayWithSystemPause(page, 30);
    const loading = page.getByRole('button', { name: 'Carregando música' });
    await expect(loading).toBeVisible({ timeout: 5000 });
    await loading.click();
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    const before = await plays(page);
    await page.waitForTimeout(7000);
    expect(await plays(page)).toBe(before);
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    await expect(notice(page)).toHaveCount(0);
  });

  test('INV-PLAY-29 INV-PLAY-05 AC6: a rádio ao vivo (áudio nativo) não passa pela retomada automática', async ({ page }) => {
    await stubApi(page);
    await page.route('https://stream.example/**', (route) =>
      route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(silentClip(20).split(',')[1], 'base64') })
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await page.locator('nav[aria-label="Navegação Principal"] button[aria-label="Rádio"]').click();
    await page.getByRole('region', { name: 'Mais rádios ao vivo' }).getByRole('button', { name: 'Rock' }).click();
    await page.getByRole('button', { name: 'Ouvir Rádio rock Teste ao vivo' }).click();
    await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 10_000 });
    await setVisibility(page, 'hidden');
    await page.waitForTimeout(1200);
    await setVisibility(page, 'visible');
    await page.waitForTimeout(2200);
    await expect(miniPlay(page)).toHaveAccessibleName('Pausar música');
    await expect(notice(page)).toHaveCount(0);
    await expect(await openLog(page)).not.toContainText('retomada automática');
  });

  const SECOND = 'BBBBBBBBBBB';
  /** The videos of the tracks after the first one: a different one, found after `delayMs`. */
  const nextVideoAfter = (page: Page, delayMs: number) =>
    page.route('**/api/resolve?*', async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get('id') === 'deezer-1') return route.fallback();
      // Nothing is learnt ahead of time: the next video is only found when the queue gets to it
      if (url.searchParams.get('warm') === '1') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ videoIds: [], warm: 'skipped' }) });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ videoIds: [SECOND] }) });
    });
  const playerState = (page: Page) => page.evaluate(() => (window as any).__ytPlayer.getPlayerState() as number);
  /** The first video ends with the app away, and the queue moves on. */
  const endWhileAway = async (page: Page) => {
    await setVisibility(page, 'hidden');
    await page.evaluate(() => {
      (window as any).__ytPlayer.set(0);
      (window as any).__skew = 30_000;
    });
  };

  test('INV-PLAY-29 R-1: faixa que mudou fora do app, com a busca da seguinte em andamento: a volta não retoma a anterior e o início da seguinte continua vigiado', async ({ page }) => {
    await playFullTrack(page, {}, () => nextVideoAfter(page, 4000));
    await endWhileAway(page);
    const before = await plays(page);
    await setVisibility(page, 'visible');
    // Past the moment the app looks at the clock, with the next video still being searched
    await page.waitForTimeout(2500);
    expect(await plays(page)).toBe(before);
    expect(await playerState(page)).not.toBe(1);
    await expect(page.getByRole('button', { name: 'Carregando música' })).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await expect.poll(() => loadedVideo(page), { timeout: 8000 }).toBe(SECOND);
    await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 8000 });
    await expect(await openLog(page)).not.toContainText('retomada automática: tentando');
  });

  test('INV-PLAY-29 R-1: faixa que começou já com o app fora e foi parada não é retomada: só a que tocava na saída', async ({ page }) => {
    await playFullTrack(page, {}, () => nextVideoAfter(page, 100));
    await endWhileAway(page);
    await expect.poll(() => loadedVideo(page), { timeout: 8000 }).toBe(SECOND);
    await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 8000 });
    await page.evaluate(() => (window as any).__ytPlayer.set(2));
    const before = await plays(page);
    await setVisibility(page, 'visible');
    await expect(notice(page).first()).toBeVisible({ timeout: 6000 });
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    expect(await plays(page)).toBe(before);
  });

  /** The player answers the resume with an error (as the real one does, a moment later). */
  const failResumeWith = (page: Page, code: number) =>
    page.evaluate((errorCode) => {
      const player = (window as any).__ytPlayer;
      player.playVideo = () => {
        (window as any).__yt.plays += 1;
        player.playVideo = () => { (window as any).__yt.plays += 1; };
        setTimeout(() => player.events.onError({ data: errorCode }), 50);
      };
    }, code);

  test('INV-PLAY-29 INV-PLAY-01 R-2: erro 150 na retomada com a prévia recusada acaba em ▶ com o aviso, sem dizer "tocando"', async ({ page }) => {
    await playFullTrack(page, { previewUrl: silentClip(20) });
    await failResumeWith(page, 150);
    await page.evaluate(() => {
      HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('refused', 'NotAllowedError'));
    });
    await awayWithSystemPause(page, 60);
    await expect.poll(() => plays(page), { timeout: 5000 }).toBeGreaterThan(0);
    await page.waitForTimeout(2500);
    await expect(page.getByRole('button', { name: 'Pausar música' })).toHaveCount(0);
    await expect(notice(page).first()).toBeVisible({ timeout: 10_000 });
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
  });

  test('INV-PLAY-29 R-2: erro 5 na retomada com a recarga bloqueada não fica carregando sem fim: ▶ com o aviso', async ({ page }) => {
    await playFullTrack(page);
    await failResumeWith(page, 5);
    await page.evaluate(() => { (window as any).__ytMode = 'blocked'; });
    await awayWithSystemPause(page, 60);
    await expect.poll(() => page.evaluate(() => (window as any).__yt.loads.length), { timeout: 5000 }).toBe(2);
    await expect(notice(page).first()).toBeVisible({ timeout: 10_000 });
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
  });

  test('INV-PLAY-29 R-3: sair da conta durante a tentativa cancela também no player: nenhum play depois, nem por tempo nem por toque', async ({ page }) => {
    await playFullTrack(page);
    await page.evaluate(() => { (window as any).__ytMode = 'blocked'; });
    await awayWithSystemPause(page, 30);
    await expect(page.getByRole('button', { name: 'Carregando música' })).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page.getByLabel('E-mail')).toBeVisible();
    const before = await plays(page);
    await page.getByLabel('E-mail').click();
    await page.waitForTimeout(3500);
    expect(await plays(page)).toBe(before);
    expect(await playerState(page)).not.toBe(1);
    expect(await page.evaluate(() => (window as any).__ytPlayer.id)).toBe('');
  });

  test('INV-PLAY-29 AC3: sair do app de novo durante a tentativa para de insistir no player enquanto está fora', async ({ page }) => {
    await playFullTrack(page);
    await page.evaluate(() => { (window as any).__ytMode = 'blocked'; });
    await awayWithSystemPause(page, 30);
    await expect(page.getByRole('button', { name: 'Carregando música' })).toBeVisible({ timeout: 5000 });
    await setVisibility(page, 'hidden');
    const before = await plays(page);
    await page.waitForTimeout(3500);
    expect(await plays(page)).toBe(before);
  });

  test('INV-PLAY-29 AC7: faixa que seguiu tocando fora do app e parou depois (pausa da pessoa, fone) volta com ▶, sem retomar', async ({ page }) => {
    await playFullTrack(page);
    await setVisibility(page, 'hidden');
    // The page slept while the video went on for 40 s, and only then was it paused: only the player's position tells
    await page.evaluate(() => {
      const player = (window as any).__ytPlayer;
      player.set(2);
      player.base += 40;
      (window as any).__skew = 60_000;
    });
    const before = await plays(page);
    await setVisibility(page, 'visible');
    await expect(notice(page).first()).toBeVisible({ timeout: 6000 });
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música');
    expect(await plays(page)).toBe(before);
    await expect(await openLog(page)).toContainText(/retomada automática: não tentada \(a faixa seguiu tocando \d+ s depois de sair\)/);
  });

  test('INV-PLAY-29 AC9: faixa que ainda carregava ao sair não é retomada', async ({ page }) => {
    await page.addInitScript(() => { (window as any).__ytMode = 'blocked'; });
    await fakeYouTube(page);
    await stubApi(page, { videoIds: [FIRST] });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await topHit(page).click();
    await expect.poll(() => loadedVideo(page)).toBe(FIRST);
    await setVisibility(page, 'hidden');
    await setVisibility(page, 'visible');
    // The start watch decides: ▶ with the "needs a tap" notice, never a resume
    await expect(miniPlay(page)).toHaveAccessibleName('Reproduzir música', { timeout: 10_000 });
    await expect(await openLog(page)).not.toContainText('retomada automática');
  });
});
