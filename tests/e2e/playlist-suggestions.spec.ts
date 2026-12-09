import { expect, test } from '@playwright/test';
import { nav, stubApi } from './fixtures';

test('playlist da biblioteca exibe 6 músicas sugeridas, permite prévia, botão +, atualização e reinício ao sair e voltar', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');

  // Create a playlist in Library > Playlists (opens the new playlist directly)
  await nav(page, 'Biblioteca').click();
  await page.getByRole('button', { name: /^Playlists/ }).click();
  await page.getByRole('button', { name: 'Nova playlist' }).click();
  await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Meu Rock');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Meu Rock' })).toBeVisible();

  const section = page.getByTestId('playlist-suggestions');
  await section.scrollIntoViewIfNeeded();

  await expect(section.getByRole('heading', { name: 'Músicas Sugeridas' })).toBeVisible();
  await expect(section.getByText('Com base nas músicas nesta playlist')).toBeVisible();

  // Shows 6 suggested tracks initially
  const rows = section.locator('[data-testid^="suggestion-row-"]');
  await expect(rows).toHaveCount(6);
  const firstSuggestionTitle = await section.getByTestId('suggestion-row-0').locator('p').first().textContent();
  expect(firstSuggestionTitle).toBeTruthy();

  // Tapping the second suggested row starts its 30s preview
  await section.getByTestId('suggestion-row-1').locator('button').first().click();
  await expect(section.getByTestId('suggestion-row-1')).toContainText('Prévia 30s');

  // Clicking "+" on the first suggested track moves it to the playlist and replaces index 0 immediately, keeping 6 rows
  await section.getByTestId('suggestion-add-0').click();
  await expect(rows).toHaveCount(6);
  await expect(page.getByRole('region', { name: 'Lista de faixas' }).getByText(firstSuggestionTitle!)).toBeVisible();
  const replacedSlotTitle = await section.getByTestId('suggestion-row-0').locator('p').first().textContent();
  expect(replacedSlotTitle).not.toBe(firstSuggestionTitle);

  // Refresh button below the 6th track loads 6 fresh suggestions
  await section.getByTestId('refresh-suggestions').click();
  await expect(rows).toHaveCount(6);
  const refreshedFirstTitle = await section.getByTestId('suggestion-row-0').locator('p').first().textContent();
  expect(refreshedFirstTitle).not.toBe(replacedSlotTitle);

  // Leaving the playlist and re-entering triggers fresh suggestions upon reaching the bottom
  await page.getByRole('button', { name: /Voltar|Playlists/ }).first().click();
  await page.getByRole('button', { name: /Meu Rock/ }).click();
  await page.getByTestId('playlist-suggestions').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('playlist-suggestions').locator('[data-testid^="suggestion-row-"]')).toHaveCount(6);
});

test('playlists externas do catálogo não mostram a seção Músicas Sugeridas', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');

  await nav(page, 'Buscar').click();
  await page.getByRole('searchbox', { name: 'Buscar' }).fill('eletrohits');
  await page.getByRole('searchbox', { name: 'Buscar' }).press('Enter');
  await page.getByRole('button', { name: /Playlist Verão/ }).click();

  await expect(page.getByText('Faixa da Playlist Um')).toBeVisible();
  await expect(page.getByTestId('playlist-suggestions')).toHaveCount(0);
});
