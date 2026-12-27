import { expect, test } from '@playwright/test';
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
