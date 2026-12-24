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
  await expect(page.getByRole('button', { name: 'Apagar playlist' })).toBeVisible();

  await clickInPlace(page.getByRole('button', { name: 'Apagar playlist' }));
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

/** WCAG contrast of an element's text against what is painted behind it (translucent layers composed). */
const contrast = (target: Locator) =>
  target.evaluate((el) => {
    const parse = (value: string) => {
      const [r, g, b, a = 1] = (value.match(/[\d.]+/g) ?? []).map(Number);
      return { r, g, b, a };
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
    const text = over(parse(getComputedStyle(el).color), background);
    const luminance = ({ r, g, b }: Color) =>
      [r, g, b]
        .map((c) => c / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [luminance(text), luminance(background)].sort((a, b) => b - a);
    return { ratio: (hi + 0.05) / (lo + 0.05), background: luminance(background) };
  });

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
}
