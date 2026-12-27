import { expect, test } from '@playwright/test';
import { nav, stubApi, TOP_HITS } from './fixtures';

test.describe('melhorias de busca, playlists, continuação automática e letras', () => {
  test('Busca: chips buscam na hora, histórico recente salva/remove/limpa e microfone aparece só quando suportado', async ({ page }) => {
    await page.addInitScript(() => {
      const win = window as unknown as Record<string, unknown>;
      delete win.SpeechRecognition;
      delete win.webkitSpeechRecognition;
    });
    await stubApi(page);
    await page.goto('/');
    await nav(page, 'Buscar').click();

    // Unsupported SpeechRecognition hides the mic button
    await expect(page.getByRole('button', { name: 'Buscar por voz' })).toHaveCount(0);

    // Tapping a genre chip submits an immediate online search and saves recent search
    await page.getByRole('button', { name: 'Alternativo 2000', exact: true }).click();
    await expect(page.getByText('Alternativo 2000 - Ao Vivo')).toBeVisible();

    // Clearing search reveals recent searches
    await page.getByRole('button', { name: 'Limpar busca', exact: true }).click();
    const recentRegion = page.getByLabel('Buscas recentes');
    await expect(recentRegion).toBeVisible();
    await expect(recentRegion.getByRole('button', { name: 'Alternativo 2000', exact: true })).toBeVisible();

    // Tapping recent search triggers immediate search again
    await recentRegion.getByRole('button', { name: 'Alternativo 2000', exact: true }).click();
    await expect(page.getByText('Alternativo 2000 - Ao Vivo')).toBeVisible();

    // Individual remove & clear
    await page.getByRole('button', { name: 'Limpar busca', exact: true }).click();
    await page.getByRole('button', { name: 'Remover Alternativo 2000 do histórico' }).click();
    await expect(page.getByLabel('Buscas recentes')).toHaveCount(0);

    // Add another search, then clear all
    await page.getByRole('button', { name: 'Rock', exact: true }).click();
    await expect(page.getByText('Rock - Ao Vivo')).toBeVisible();
    await page.getByRole('button', { name: 'Limpar busca', exact: true }).click();
    await page.getByRole('button', { name: 'Limpar', exact: true }).click();
    await expect(page.getByLabel('Buscas recentes')).toHaveCount(0);
  });

  test('Busca por voz aparece e dispara busca quando SpeechRecognition existe', async ({ page }) => {
    await page.addInitScript(() => {
      class FakeSpeechRecognition {
        lang = '';
        interimResults = false;
        maxAlternatives = 1;
        onstart: (() => void) | null = null;
        onresult: ((e: { results: { transcript: string }[][] }) => void) | null = null;
        onerror: (() => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          this.onstart?.();
          setTimeout(() => {
            this.onresult?.({ results: [[{ transcript: 'Legião Urbana' }]] });
            this.onend?.();
          }, 30);
        }
      }
      (window as unknown as { SpeechRecognition: typeof FakeSpeechRecognition }).SpeechRecognition = FakeSpeechRecognition;
    });
    await stubApi(page);
    await page.goto('/');
    await nav(page, 'Buscar').click();

    const micBtn = page.getByRole('button', { name: 'Buscar por voz', exact: true });
    await expect(micBtn).toBeVisible();
    await micBtn.click();
    await expect(page.getByText('Legião Urbana - Ao Vivo')).toBeVisible();
  });

  test('Playlists: Aleatório, ordenação A-Z / Artista e modo Reordenar persistem após recarregar', async ({ page }) => {
    await stubApi(page);
    await page.goto('/');

    // Create playlist
    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await page.getByRole('button', { name: 'Nova playlist' }).click();
    await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Minhas');
    await page.getByRole('button', { name: 'Criar', exact: true }).click();

    // Add 3 tracks from Top Hits (Primeira, Segunda, Terceira)
    await nav(page, 'Início').click();
    await page.getByRole('button', { name: 'Ver todas as faixas de Top Hits' }).click();
    for (const idx of [0, 1, 2]) {
      await page.getByRole('button', { name: `Adicionar ${TOP_HITS[idx].title} a uma playlist`, exact: true }).click();
      await page.getByRole('button', { name: /Minhas/ }).click();
      await page.getByRole('button', { name: 'Pronto' }).click();
    }

    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await page.getByRole('button', { name: /Minhas/ }).click();

    // Sort by title A-Z -> Primeira, Segunda, Terceira
    const menu = page.getByRole('dialog', { name: 'Opções da playlist' });
    await page.getByRole('button', { name: 'Opções da playlist' }).click();
    await menu.getByRole('button', { name: 'Ordenar por título', exact: true }).click();
    const titles = async () => page.locator('main [role=button]').allInnerTexts();
    const beforeMove = await titles();
    expect(beforeMove[0]).toContain('Primeira Faixa');
    expect(beforeMove[1]).toContain('Segunda Faixa');

    // Reorder: move first track down
    await page.getByRole('button', { name: 'Opções da playlist' }).click();
    await menu.getByRole('button', { name: 'Reordenar', exact: true }).click();
    await page.getByRole('button', { name: 'Mover Primeira Faixa para baixo', exact: true }).click();
    await page.getByRole('button', { name: 'Concluir', exact: true }).click();

    // Retried: the rows are content-visibility:auto, so their text is empty until the browser paints them
    const rows = page.locator('main [role=button]');
    await expect(rows.nth(0)).toContainText('Segunda Faixa', { useInnerText: true });
    await expect(rows.nth(1)).toContainText('Primeira Faixa', { useInnerText: true });

    // Shuffle playback works
    await page.getByRole('button', { name: 'Aleatório', exact: true }).click();
    await expect(page.getByRole('button', { name: /Abrir player expandido/ })).toBeVisible();

    // Order persisted across reload
    await page.reload();
    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await page.getByRole('button', { name: /Minhas/ }).click();
    await expect(rows.nth(0)).toContainText('Segunda Faixa', { useInnerText: true });
    await expect(rows.nth(1)).toContainText('Primeira Faixa', { useInnerText: true });
  });

  test('Player: continuação automática no fim da fila adiciona faixas parecidas e pode ser alternada nos Ajustes', async ({ page }) => {
    await stubApi(page, { videoIds: ['vidAuto0001'] });
    await page.goto('/');

    // Search returns 2 tracks ("Eletro - Ao Vivo", "Eletro - Acústico")
    await nav(page, 'Buscar').click();
    await page.getByRole('button', { name: 'Rock', exact: true }).click();
    await expect(page.getByText('Rock - Ao Vivo')).toBeVisible();

    // Play first track and open expanded player
    await page.getByText('Rock - Ao Vivo').first().click();
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();

    // Skip to 2nd track (end of queue), then skip past end -> Autoplay loads artist radio track!
    const nextBtn = page.getByRole('button', { name: 'Próxima faixa', exact: true });
    await nextBtn.click();
    await expect(page.getByRole('heading', { level: 2, name: 'Rock - Acústico' })).toBeVisible();

    await nextBtn.click();
    await expect(page.getByRole('heading', { level: 2, name: 'Faixa do Rádio do Artista' })).toBeVisible({ timeout: 6000 });

    // Queue Autoplay switch works
    await page.getByRole('button', { name: 'Fila de reprodução', exact: true }).click();
    const autoSwitch = page.getByRole('switch', { name: 'Reprodução automática' });
    await expect(autoSwitch).toHaveAttribute('aria-checked', 'true');
    await autoSwitch.click();
    await expect(autoSwitch).toHaveAttribute('aria-checked', 'false');

    // Also reflected in SettingsMenu
    await page.getByRole('button', { name: 'Minimizar player' }).click();
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: 'Reprodução', exact: true }).click();
    const settingsAutoSwitch = page.getByRole('dialog', { name: 'Ajustes' }).getByRole('switch', { name: 'Reprodução automática' });
    await expect(settingsAutoSwitch).toHaveAttribute('aria-checked', 'false');
    await settingsAutoSwitch.click();
    await expect(settingsAutoSwitch).toHaveAttribute('aria-checked', 'true');
  });

  test('Letras: consulta com duração exata e usa cache ao alternar faixas', async ({ page }) => {
    const requestedUrls: string[] = [];
    await stubApi(page, { videoIds: ['vidLyrics01'] });
    await page.route('https://lrclib.net/**', async (route) => {
      requestedUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({
          duration: 180,
          syncedLyrics: '[00:00.00]Linha sincronizada por duração'
        })
      });
    });

    await page.goto('/');
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();

    await expect(page.getByRole('button', { name: 'Letra', exact: true })).toBeVisible({ timeout: 5000 });
    expect(requestedUrls.length).toBe(1);
    expect(requestedUrls[0]).toContain('/api/get?');
    expect(requestedUrls[0]).toContain('duration=180');

    // Switch to next track and back to first: first track lyrics come from cache without refetch
    await page.getByRole('button', { name: 'Próxima faixa', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Segunda Faixa' })).toBeVisible();
    await page.getByRole('button', { name: 'Faixa anterior', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Primeira Faixa' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Letra', exact: true })).toBeVisible();
    expect(requestedUrls.length).toBe(2);
  });
});
