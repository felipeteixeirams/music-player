import { expect, test, type Locator, type Page } from '@playwright/test';
import { nav, stubApi, TOP_HITS } from './fixtures';

/** LAYOUT-1 (docs/specs/current/layout-fixes.spec.md): menus and sheets that got in the way of using the app. */

/** Clicks without Playwright scrolling the button into view first, so the page stays where it is. */
const clickInPlace = (target: Locator) => target.evaluate((el) => (el as HTMLElement).click());

const openSmartSheet = async (page: Page) => {
  await nav(page, 'Biblioteca').click();
  await page.getByRole('button', { name: /^Playlists/ }).click();
  await page.getByRole('button', { name: 'Criar com IA' }).click();
  await expect(page.getByRole('heading', { name: 'Criar com IA' })).toBeVisible();
};

test('LAYOUT-1 AC1, INV-UI-16: o menu "⋯" da faixa abre encostado na base da tela, com a página rolada em qualquer ponto', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  const actions = page.getByRole('button', { name: `Mais ações de ${TOP_HITS[0].title}`, exact: true }).first();
  await expect(actions).toBeAttached();
  const viewport = page.viewportSize()!;
  const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(maxScroll).toBeGreaterThan(0);

  for (const position of [0, Math.round(maxScroll / 2), maxScroll]) {
    await page.evaluate((y) => window.scrollTo(0, y), position);
    await clickInPlace(actions);
    const panel = page.getByRole('dialog', { name: `Ações de ${TOP_HITS[0].title}` });
    await expect(panel).toBeVisible();
    // The sheet slides in: wait for it to settle on the bottom edge of the window
    await expect.poll(async () => {
      const box = (await panel.boundingBox())!;
      return Math.round(box.y + box.height);
    }, { message: `base do menu com a página em ${position}` }).toBe(viewport.height);
    expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(0);
    await panel.getByRole('button', { name: 'Cancelar' }).click();
    await expect(panel).toHaveCount(0);
  }
});

test('LAYOUT-1 AC2, INV-UI-16: em 375x667 os botões de "Apagar playlist" ficam visíveis e acima da barra de abas', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await stubApi(page);
  await page.goto('/');
  // A playlist of ten tracks: the screen is taller than the window
  await openSmartSheet(page);
  await page.locator('#smart-prompt').fill('Rock clássico para viagem');
  await page.getByRole('button', { name: 'Criar playlist' }).click();
  await page.getByRole('button', { name: 'Salvar na Biblioteca' }).click();
  await expect(page.getByRole('button', { name: 'Opções da playlist' })).toBeVisible();

  await clickInPlace(page.getByRole('button', { name: 'Opções da playlist' }));
  // LAYOUT-3: the menu sits on the bottom edge and keeps the safe area of the iPhone under it
  await page.addStyleTag({ content: ':root { --safe-bottom: 34px !important; }' });
  const menu = page.getByRole('dialog', { name: 'Opções da playlist' });
  await expect.poll(async () => {
    const box = (await menu.boundingBox())!;
    return Math.round(box.y + box.height);
  }).toBe(667);
  await expect(menu).toHaveCSS('padding-bottom', '50px');
  await clickInPlace(menu.getByRole('button', { name: 'Apagar playlist' }));
  const dialog = page.getByRole('alertdialog', { name: 'Apagar playlist?' });
  await expect(dialog).toBeVisible();
  const barTop = (await page.locator('nav[aria-label="Navegação Principal"]').boundingBox())!.y;

  for (const name of ['Cancelar', 'Apagar']) {
    const button = dialog.getByRole('button', { name, exact: true });
    const box = (await button.boundingBox())!;
    expect(box.y, `${name} dentro da tela`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `${name} acima da barra de abas`).toBeLessThanOrEqual(barTop);
    const onTop = await button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(onTop, `${name} sem nada por cima`).toBe(true);
  }
});

test('LAYOUT-1 AC3, INV-UI-17: o menu do artista no player tem fundo opaco', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
  await page.getByRole('button', { name: /Abrir player expandido/ }).click();
  await page.getByRole('button', { name: /^Opções do artista/ }).first().click();
  const panel = page.getByRole('dialog', { name: 'Opções da faixa' }).locator(':scope > div');
  // rgb(...) without an alpha channel: opaque
  await expect(panel).toHaveCSS('background-color', /^rgb\(\d+, \d+, \d+\)$/);
});

/** WCAG contrast of an element's text (or placeholder) against what is painted behind it (translucent layers composed). */
const contrast = (target: Locator, pseudo?: '::placeholder') =>
  target.evaluate((el, pseudoElement) => {
    // A canvas turns any CSS color (rgb, oklab, oklch) into sRGB bytes
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const parse = (value: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    type Color = ReturnType<typeof parse>;
    const over = (top: Color, base: Color) => ({
      r: top.r * top.a + base.r * (1 - top.a),
      g: top.g * top.a + base.g * (1 - top.a),
      b: top.b * top.a + base.b * (1 - top.a),
      a: 1
    });
    const layers: Color[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color.a > 0) layers.push(color);
      if (color.a === 1) break;
    }
    const background = layers.reverse().reduce((base, layer) => over(layer, base), { r: 0, g: 0, b: 0, a: 1 });
    const text = over(parse(getComputedStyle(el, pseudoElement).color), background);
    const luminance = ({ r, g, b }: Color) =>
      [r, g, b]
        .map((c) => c / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [luminance(text), luminance(background)].sort((a, b) => b - a);
    return { ratio: (hi + 0.05) / (lo + 0.05), background: luminance(background) };
  }, pseudo);

for (const scheme of ['light', 'dark'] as const) {
  test(`LAYOUT-1 AC4, INV-UI-17: "Criar com IA" usa as cores do tema e é legível no ${scheme === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('aurastream_appearance', value), scheme);
    await stubApi(page);
    await page.goto('/');
    await openSmartSheet(page);
    const sheet = page.getByRole('dialog', { name: 'Criar com IA' });

    for (const text of [
      sheet.getByRole('heading', { name: 'Criar com IA' }),
      sheet.getByText('Descreva a playlist'),
      sheet.getByRole('button', { name: 'Queen com as melhores músicas' })
    ]) {
      const measured = await contrast(text);
      expect(measured.ratio).toBeGreaterThanOrEqual(4.5);
      if (scheme === 'light') expect(measured.background).toBeGreaterThan(0.6);
      else expect(measured.background).toBeLessThan(0.1);
    }
  });

  test(`LAYOUT-1 AC4, INV-UI-17: em "Criar com IA" o texto secundário, o placeholder, a prévia e os erros têm 4,5:1 no ${scheme === 'light' ? 'claro' : 'escuro'}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('aurastream_appearance', value), scheme);
    await stubApi(page);
    // Fails the first request and every "add more", so that both error messages show up
    let calls = 0;
    await page.route('**/api/smart-playlist', (route) => {
      calls += 1;
      const body = route.request().postDataJSON() as { exclude?: unknown[] };
      if (calls === 1 || body.exclude) return route.fulfill({ status: 500, json: { error: 'Falha de teste.' } });
      return route.fallback();
    });
    await page.goto('/');
    await openSmartSheet(page);
    const sheet = page.getByRole('dialog', { name: 'Criar com IA' });
    const readable = async (name: string, target: Locator, pseudo?: '::placeholder') => {
      await expect(target, name).toBeVisible();
      expect((await contrast(target, pseudo)).ratio, name).toBeGreaterThanOrEqual(4.5);
    };

    await readable('placeholder do pedido', sheet.locator('#smart-prompt'), '::placeholder');
    await sheet.locator('#smart-prompt').fill('Rock clássico para viagem');
    await sheet.getByRole('button', { name: 'Criar playlist' }).click();
    await readable('erro ao criar', sheet.getByText('Falha de teste.'));

    await sheet.getByRole('button', { name: 'Criar playlist' }).click();
    await readable('contagem', sheet.getByText(/^\d+ músicas$/));
    await readable('dica da prévia', sheet.getByText('Toque em ▶ para ouvir 30 s'));
    await readable('artista', sheet.locator('.divide-y span.truncate').nth(1));
    await sheet.getByRole('button', { name: /^Adicionar \d+ músicas$/ }).click();
    await readable('erro ao adicionar', sheet.getByText('Falha de teste.'));

    const title = sheet.locator('#smart-title');
    const taken = await title.inputValue();
    await title.fill('');
    await readable('placeholder do nome', title, '::placeholder');
    await title.fill(taken);
    await sheet.getByRole('button', { name: 'Salvar na Biblioteca' }).click();
    await expect(sheet).toHaveCount(0);
    await page.reload();
    await openSmartSheet(page);
    await sheet.locator('#smart-prompt').fill('Rock clássico para viagem');
    await sheet.getByRole('button', { name: 'Criar playlist' }).click();
    await sheet.locator('#smart-title').fill(taken);
    await readable('nome repetido', sheet.getByText('Você já tem uma playlist com esse nome. Escolha outro.'));
  });
}

test('LAYOUT-1 AC4: o rodapé de "Criar com IA" soma a folga da base do iPhone', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  await openSmartSheet(page);
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-bottom', '34px'));
  const body = page.getByRole('dialog', { name: 'Criar com IA' }).locator('.overflow-y-auto').first();
  // 16 px of the sheet plus the 34 px of the home indicator
  await expect(body).toHaveCSS('padding-bottom', '50px');
});

/** LAYOUT-2: what bothers, not what breaks. */

/** x of the first card that is still on screen (past the 16 px gutter) of a horizontal carousel. */
const firstVisibleCardX = (scroller: Locator) =>
  scroller.evaluate((el) => {
    const card = Array.from(el.children).find((child) => child.getBoundingClientRect().right > 16)!;
    return Math.round(card.getBoundingClientRect().x);
  });

test('LAYOUT-2 AC1, INV-UI-18: sem feed salvo, "Escolhidos para você" começa no primeiro cartão', async ({ page }) => {
  await stubApi(page);
  // The feed arrives late: the card that uses it enters before the one already on screen
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/feed*', async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto('/');
  const section = page.locator('section[aria-label="Escolhidos para você"]');
  await expect(section.getByTestId('home-create-ai')).toBeVisible();
  release();
  const first = section.locator('[data-mix]').first();
  await expect(first).toBeAttached();
  await expect.poll(async () => Math.round((await first.boundingBox())!.x), { message: 'x do primeiro cartão' }).toBe(16);
});

test('LAYOUT-2 AC2, INV-UI-18: o primeiro cartão visível dos carrosséis fica alinhado aos títulos, também depois de rolar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 667 });
  await stubApi(page);
  await page.goto('/');
  const section = page.locator('section[aria-label="Top Hits"]');
  const scroller = section.locator('.overflow-x-auto');
  await expect(scroller).toBeVisible();
  const titleX = Math.round((await section.getByRole('heading', { name: 'Top Hits' }).boundingBox())!.x);
  expect(titleX).toBe(16);
  await expect.poll(() => firstVisibleCardX(scroller), { message: 'ao abrir' }).toBe(16);

  await scroller.evaluate((el) => el.scrollTo({ left: 150, behavior: 'instant' }));
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft), { message: 'rolou' }).toBeGreaterThan(100);
  await expect.poll(() => firstVisibleCardX(scroller), { message: 'depois de rolar' }).toBe(16);
});

test('LAYOUT-2 AC3, INV-UI-19: o campo de busca tem um só "X" (sem o nativo do navegador)', async ({ page }) => {
  // Without the microphone, the spot of the native clear button is not covered by anything of the app
  await page.addInitScript(() => {
    for (const name of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, name, { value: undefined });
  });
  await stubApi(page);
  await page.goto('/');
  await nav(page, 'Buscar').click();
  const input = page.getByRole('searchbox', { name: 'Buscar' });
  await input.fill('abc');
  await expect(page.getByRole('button', { name: 'Limpar busca' })).toHaveCount(1);
  // The native button sits at the end of the text area, just before the 64 px reserved for the app's buttons
  const box = (await input.boundingBox())!;
  await input.hover();
  for (const fromEnd of [68, 72, 76]) await page.mouse.click(box.x + box.width - fromEnd, box.y + box.height / 2);
  await expect(input).toHaveValue('abc');
});

test('LAYOUT-2 AC4, INV-UI-20: abaixo de 420 px as listas escondem a duração e mantêm os três botões', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  const list = page.locator('section[aria-label="Mix das coleções"]');
  const row = list.locator('[role=button]').first();
  const duration = row.getByText('03:00', { exact: true });
  await expect(row).toBeAttached();
  await row.scrollIntoViewIfNeeded();

  for (const width of [320, 375, 419, 420, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    if (width < 420) await expect(duration, `duração em ${width}px`).toBeHidden();
    else await expect(duration, `duração em ${width}px`).toBeVisible();
    for (const name of [/^Adicionar .* a uma playlist$/, /favoritos$/, /^Mais ações de /]) {
      await expect(row.getByRole('button', { name }), `botão em ${width}px`).toBeVisible();
    }
  }
});

for (const [label, key, value] of [
  ['claro', 'aurastream_appearance', 'light'],
  ['escuro', 'aurastream_appearance', 'dark'],
  ['Clássico Azul', 'aurastream_theme', 'azul'],
  ['Clássico Ferro', 'aurastream_theme', 'ferro']
]) {
  test(`LAYOUT-2 AC5, INV-UI-21: o cartão "Importar do Spotify" tem contraste de 4,5:1 no ${label}`, async ({ page }) => {
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [key, value]);
    await stubApi(page);
    await page.goto('/');
    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    const card = page.getByRole('button', { name: /^Importar do Spotify/ });
    for (const text of ['Importar do Spotify', 'Cole o link de uma playlist pública para sincronizar']) {
      expect((await contrast(card.getByText(text))).ratio, text).toBeGreaterThanOrEqual(4.5);
    }
  });
}
