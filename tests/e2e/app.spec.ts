import { expect, test, type Page } from '@playwright/test';
import { fakeYouTube, loadedVideo, nav, openLibrary, pagedArtistTop, silentClip, stubApi, TOP_HITS } from './fixtures';

const COLLECTION_NAMES = ['Top Hits', 'Classic Rock', 'Alternative & Indie', 'Lofi Chill', 'Synthwave & Retrowave'];

let apiRequests: string[] = [];

test.beforeEach(async ({ page }) => {
  apiRequests = await stubApi(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
});

test('a tela Início mostra os cartões personalizados e um carrossel por coleção', async ({ page }) => {
  await expect(page.locator('section[aria-label="Escolhidos para você"]')).toBeVisible();
  for (const name of COLLECTION_NAMES) {
    await expect(page.locator(`section[aria-label="${name}"]`)).toBeVisible();
  }
});

test('a barra de abas troca de tela e a pílula acompanha a aba ativa', async ({ page }) => {
  for (const [tab, title] of [['Rádio', 'Rádio'], ['Biblioteca', 'Biblioteca'], ['Buscar', 'Buscar'], ['Início', 'Início']] as const) {
    await nav(page, tab).click();
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(nav(page, tab)).toHaveAttribute('aria-current', 'page');

    // The sliding pill settles exactly behind the active tab
    await expect
      .poll(async () => {
        const pill = await page.locator('nav[aria-label="Navegação Principal"] span[aria-hidden]').first().boundingBox();
        const button = await nav(page, tab).boundingBox();
        return pill && button ? Math.abs(pill.x - button.x) : Infinity;
      })
      .toBeLessThan(3);
  }
});

test('Buscar mostra a grade de coleções, busca online e volta à grade ao limpar', async ({ page }) => {
  await nav(page, 'Buscar').click();
  await expect(page.getByRole('heading', { name: 'Explorar tudo' })).toBeVisible();
  for (const name of COLLECTION_NAMES) await expect(page.getByRole('button', { name })).toBeVisible();

  const box = page.getByRole('searchbox', { name: 'Buscar' });
  await box.fill('creed');
  await box.press('Enter');
  await expect(page.getByText('creed - Ao Vivo')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Explorar tudo' })).toBeHidden();

  await box.fill('');
  await expect(page.getByRole('heading', { name: 'Explorar tudo' })).toBeVisible();
});

test('INV-CAT-01: a busca mostra o álbum do iTunes e as playlists, e cada um abre com as faixas', async ({ page }) => {
  await nav(page, 'Buscar').click();
  const box = page.getByRole('searchbox', { name: 'Buscar' });
  await box.fill('summer eletrohits');
  await box.press('Enter');

  const albums = page.locator('section[aria-label="Álbuns"]');
  const playlists = page.locator('section[aria-label="Playlists"]');
  await expect(albums.getByRole('button', { name: /Summer Eletrohits 2020/ })).toBeVisible();
  await expect(playlists.getByRole('button', { name: /Playlist Verão/ })).toBeVisible();
  await expect(playlists.getByText('Dona da Lista · 30 faixas')).toBeVisible();

  await albums.getByRole('button', { name: /Summer Eletrohits 2020/ }).click();
  await expect(page.getByTestId('album-page').getByText('Faixa Oficial Um')).toBeVisible();
  await expect(page.getByText('Vários Artistas · 2020')).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Buscar' }).click();

  await page.locator('section[aria-label="Playlists"]').getByRole('button', { name: /Playlist Verão/ }).click();
  const playlistPage = page.getByTestId('album-page');
  await expect(playlistPage.getByText('Faixa da Playlist Um')).toBeVisible();
  await expect(playlistPage.getByText('Playlist', { exact: true })).toBeVisible();
  // The creator is not an artist: it is not a link to an artist page
  await expect(playlistPage.getByRole('button', { name: 'Dona da Lista' })).toHaveCount(0);
});

test('INV-RAD-01: a página do artista inicia a rádio dele, que toca e aparece no mini player; falha mostra aviso sem tocar', async ({ page }) => {
  await nav(page, 'Buscar').click();
  const box = page.getByRole('searchbox', { name: 'Buscar' });
  await box.fill('artista');
  await box.press('Enter');
  await page.locator('section[aria-label="Artistas"]').getByRole('button', { name: 'Artista Teste' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Artista Teste' })).toBeVisible();

  // A failing radio says so and starts nothing
  await page.route('**/api/radio?artist=*', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"falha"}' }));
  await page.getByRole('button', { name: 'Iniciar rádio de Artista Teste' }).click();
  await expect(page.getByRole('alert')).toContainText('Não foi possível iniciar a rádio de Artista Teste');
  await expect(page.getByRole('button', { name: /Abrir player expandido/ })).toHaveCount(0);

  // The radio works: its first track plays and the mini player shows it
  await page.unroute('**/api/radio?artist=*');
  await page.getByRole('button', { name: 'Iniciar rádio de Artista Teste' }).click();
  await expect(page.getByRole('button', { name: /Abrir player expandido para Faixa do Rádio do Artista/ })).toBeVisible();
});

test('INV-UI-06: a busca lista artistas, a página do artista toca as mais tocadas abre os álbuns e os artistas semelhantes', async ({ page }) => {
  await nav(page, 'Buscar').click();
  const box = page.getByRole('searchbox', { name: 'Buscar' });
  await box.fill('artista');
  await box.press('Enter');
  const artists = page.locator('section[aria-label="Artistas"]');
  await expect(artists.getByRole('button', { name: 'Artista Teste' })).toBeVisible();

  await artists.getByRole('button', { name: 'Artista Teste' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Artista Teste' })).toBeVisible();
  await expect(page.getByText('1.234.567 ouvintes')).toBeVisible();
  await expect(page.getByText('Músicas mais tocadas')).toBeVisible();
  await expect(page.getByText('Hit Número Dois')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reproduzir', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aleatório' })).toBeVisible();

  await page.getByRole('button', { name: 'Reproduzir', exact: true }).click();
  await expect(page.getByText('Hit Número Um').first()).toBeVisible();

  // Albums: the artist's albums open a page with the tracks in album order; back returns to the artist
  await page.locator('section[aria-label="Álbuns"]').getByRole('button', { name: /Álbum Teste/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Álbum Teste' })).toBeVisible();
  await expect(page.getByText('Artista Teste · 2001')).toBeVisible();
  await expect(page.getByText('Faixa do Álbum Dois')).toBeVisible();
  await page.getByRole('button', { name: 'Artista Teste' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Artista Teste' })).toBeVisible();
  await expect(page.getByText('Hit Número Dois')).toBeVisible();

  // Related artists open another artist page; back returns to the first one, then to the results
  await page.locator('section[aria-label="Artistas semelhantes"]').getByRole('button', { name: 'Artista Parecido' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Artista Parecido' })).toBeVisible();
  await expect(page.getByText('Sucesso do Parecido')).toBeVisible();
  await page.getByRole('button', { name: 'Artista Teste' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Artista Teste' })).toBeVisible();

  // Back goes to the results, still there
  await page.getByRole('button', { name: 'Buscar' }).first().click();
  await expect(artists.getByRole('button', { name: 'Artista Teste' })).toBeVisible();
});

test('Ver tudo abre a coleção, carrega a próxima página e o botão de voltar retorna', async ({ page }) => {
  await page.getByRole('button', { name: 'Ver todas as faixas de Top Hits' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Top Hits' })).toBeVisible();

  // The feed brought 3 of the 6 tracks; the list asks for the rest by itself as the end of the page comes into view
  const rows = page.locator('main [role=button]');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(rows).toHaveCount(6);
  await expect(page.getByText('Sexta Faixa')).toBeVisible();
  expect(apiRequests).toContain('/api/category?id=top-hits&index=3');
  // ...and stops asking once the collection is complete
  expect(apiRequests.filter((r) => r.startsWith('/api/category'))).toHaveLength(1);

  await page.getByRole('button', { name: 'Início' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
});

test('INV-UI-13: a coleção aberta pela home tem Reproduzir (a primeira faixa) e Aleatório (uma faixa da coleção)', async ({ page }) => {
  await page.getByRole('button', { name: 'Ver todas as faixas de Classic Rock' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Classic Rock' })).toBeVisible();
  const play = page.getByRole('button', { name: 'Reproduzir', exact: true });
  const shuffle = page.getByRole('button', { name: 'Aleatório' });
  await expect(play).toBeEnabled();
  await expect(shuffle).toBeEnabled();

  await play.click();
  await expect(page.getByRole('button', { name: /Abrir player expandido para Rock Um/ })).toBeVisible();

  await page.getByRole('button', { name: 'Início' }).first().click();
  await page.getByRole('button', { name: 'Ver todas as faixas de Classic Rock' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Classic Rock' })).toBeVisible();
  await page.getByRole('button', { name: 'Aleatório' }).click();
  await expect(page.getByRole('button', { name: /Abrir player expandido para Rock (Um|Dois|Três)/ })).toBeVisible();
});

test('tocar uma faixa mostra o mini player e abre e fecha o player completo', async ({ page }) => {
  await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
  const mini = page.getByRole('button', { name: new RegExp(`Abrir player expandido para ${TOP_HITS[0].title}`) });
  await expect(mini).toBeVisible();

  await mini.click();
  await expect(page.getByLabel('Minimizar player expandido')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: TOP_HITS[0].title })).toBeVisible();
  await expect(page.getByLabel('Próxima faixa', { exact: true })).toBeVisible();

  await page.getByLabel('Minimizar player expandido').click();
  await expect(page.getByLabel('Minimizar player expandido')).toBeHidden();
});

test('favoritar leva a faixa à Biblioteca, com Artistas e Álbuns derivados', async ({ page }) => {
  // A favorited heart is renamed "Desfavoritar", so each one is found by its track
  const carousel = page.locator('section[aria-label="Top Hits"]');
  await carousel.getByRole('button', { name: `Favoritar ${TOP_HITS[0].title}`, exact: true }).click();
  await carousel.getByRole('button', { name: `Favoritar ${TOP_HITS[2].title}`, exact: true }).click();

  await nav(page, 'Biblioteca').click();
  await expect(page.getByRole('button', { name: /Músicas favoritas/ })).toContainText('2');
  await expect(page.getByRole('button', { name: /Artistas/ })).toContainText('2');

  await page.getByRole('button', { name: /Artistas/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Artistas' })).toBeVisible();
  await page.getByRole('button', { name: /Artista Dois/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Artista Dois' })).toBeVisible();
  await expect(page.getByText(TOP_HITS[2].title)).toBeVisible();

  // Tapping the tab again goes back to the menu
  await nav(page, 'Biblioteca').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Biblioteca' })).toBeVisible();
});

test('os favoritos continuam depois de recarregar a página', async ({ page }) => {
  await page.locator('section[aria-label="Top Hits"]').getByRole('button', { name: /^Favoritar/ }).first().click();
  await page.reload();
  await nav(page, 'Biblioteca').click();
  await expect(page.getByRole('button', { name: /Músicas favoritas/ })).toContainText('1');
});

test('a Rádio lista as estações ao vivo e o mix por gênero', async ({ page }) => {
  await nav(page, 'Rádio').click();
  await expect(page.getByRole('heading', { name: 'Ao vivo', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pop', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tocar a rádio Estação Pop' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ouvir .* ao vivo$/ }).first()).toBeVisible();
});

test('INV-LIVE-04: a Rádio lista emissoras ao vivo por estilo, toca uma delas por áudio nativo e avisa o diretório', async ({ page }) => {
  await nav(page, 'Rádio').click();
  const region = page.getByRole('region', { name: 'Mais rádios ao vivo' });
  await expect(region).toBeVisible();

  await region.getByRole('button', { name: 'Rock' }).click();
  const tile = page.getByRole('button', { name: 'Ouvir Rádio rock Teste ao vivo' });
  await expect(tile).toBeVisible();

  await tile.click();
  await expect(page.getByRole('button', { name: 'Pausar música' })).toBeVisible();
  // The radio plays from an audio tag (no YouTube) and the directory is told, once
  await expect.poll(() => apiRequests.filter((r) => r.startsWith('/api/radio?click=')).length).toBe(1);
  expect(apiRequests.some((r) => r.startsWith('/api/resolve?') && !r.includes('usage'))).toBe(false);
});

test('INV-UI-01: carrosséis e listas não mostram o total de faixas', async ({ page }) => {
  await expect(page.getByRole('region', { name: 'Top Hits' })).toBeVisible();
  await expect(page.getByText(/^\d+ (de \d+ )?faixas?$/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Ver todas as faixas de Top Hits' }).click();
  await expect(page.getByRole('heading', { name: 'Top Hits' }).first()).toBeVisible();
  await expect(page.getByText(/^\d+ (de \d+ )?faixas?$/)).toHaveCount(0);
});

test('o menu de ajustes abre o gerenciador de cache', async ({ page }) => {
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: /^Armazenamento/ }).click();
  await page.getByRole('button', { name: /Gerenciar cache local/ }).click();
  await expect(page.getByText('Gerenciamento de Cache')).toBeVisible();
});

test('INV-UI-11: sem outras versões da faixa, o menu do player não oferece "Tocar outra versão"', async ({ page }) => {
  await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
  await page.getByRole('button', { name: /Abrir player expandido/ }).click();
  await expect(page.getByLabel('Minimizar player expandido')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Tocar outra versão' })).toHaveCount(0);
});

test.describe('com duas versões da faixa no YouTube', () => {
  const FIRST = 'AAAAAAAAAAA';
  const SECOND = 'BBBBBBBBBBB';

  test.beforeEach(async ({ page }) => {
    // The hidden player is a fake; nothing here may reach YouTube
    await fakeYouTube(page);
    apiRequests = await stubApi(page, { videoIds: [FIRST, SECOND] });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  });

  test('INV-UI-11: "Tocar outra versão" (no menu ⋯) troca o vídeo, avisa qual e lembra a escolha depois de recarregar', async ({ page }) => {
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await expect.poll(() => loadedVideo(page)).toBe(FIRST);

    await page.getByRole('button', { name: /Abrir player expandido/ }).click();
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('menuitem', { name: 'Tocar outra versão' }).click();
    await expect.poll(() => loadedVideo(page)).toBe(SECOND);
    await expect(page.getByText('Tocando outra versão (2 de 2).').first()).toBeVisible();

    // Again: wraps around to the first
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('menuitem', { name: 'Tocar outra versão' }).click();
    await expect.poll(() => loadedVideo(page)).toBe(FIRST);
    await expect(page.getByText('Tocando outra versão (1 de 2).').first()).toBeVisible();

    // Leave it on the second and play the same track after a reload: the second plays first
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('menuitem', { name: 'Tocar outra versão' }).click();
    await expect.poll(() => loadedVideo(page)).toBe(SECOND);
    await page.reload();
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await expect.poll(() => loadedVideo(page)).toBe(SECOND);
  });

  test('INV-UI-11: o aviso "Tocando outra versão" some sozinho depois de alguns segundos', async ({ page }) => {
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await expect.poll(() => loadedVideo(page)).toBe(FIRST);
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('menuitem', { name: 'Tocar outra versão' }).click();
    await expect(page.getByText('Tocando outra versão (2 de 2).').first()).toBeVisible();
    await expect(page.getByText('Tocando outra versão (2 de 2).')).toHaveCount(0, { timeout: 9000 });
  });
});

test.describe('playlists', () => {
  const addToPlaylist = async (page: import('@playwright/test').Page, title: string, playlist: string) => {
    await page.getByRole('button', { name: `Adicionar ${title} a uma playlist`, exact: true }).click();
    await page.getByRole('button', { name: new RegExp(playlist) }).click();
    await page.getByRole('button', { name: 'Pronto' }).click();
  };

  test('criar, adicionar faixas, tocar, remover e manter depois de recarregar', async ({ page }) => {
    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Playlists' })).toBeVisible();

    await page.getByRole('button', { name: 'Nova playlist' }).click();
    await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Estrada');
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Estrada' })).toBeVisible();
    await expect(page.getByText('Esta playlist está vazia')).toBeVisible();

    // Add two tracks of a collection through the sheet
    await nav(page, 'Início').click();
    await page.getByRole('button', { name: 'Ver todas as faixas de Top Hits' }).click();
    await addToPlaylist(page, TOP_HITS[0].title, 'Estrada');
    await addToPlaylist(page, TOP_HITS[1].title, 'Estrada');

    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await expect(page.getByRole('button', { name: /Estrada/ })).toContainText('2');
    await page.getByRole('button', { name: /Estrada/ }).click();
    const rows = page.locator('main [role=button]');
    await expect(rows).toHaveCount(2);

    await page.getByRole('button', { name: 'Tocar', exact: true }).click();
    await expect(page.getByRole('button', { name: new RegExp(`Abrir player expandido para ${TOP_HITS[0].title}`) })).toBeVisible();

    await page.getByRole('button', { name: `Mais ações de ${TOP_HITS[0].title}`, exact: true }).click();
    await page.getByRole('button', { name: 'Remover da playlist' }).click();
    await expect(rows).toHaveCount(1);

    await page.reload();
    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await expect(page.getByRole('button', { name: /Estrada/ })).toContainText('1');
  });

  test('uma faixa pode ir para uma playlist nova direto da folha, e o player completo também a abre', async ({ page }) => {
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();
    await page.getByLabel('Salvar nos favoritos e em playlists').click();

    await page.getByRole('button', { name: 'Nova playlist' }).click();
    await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Treino');
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await expect(page.getByRole('button', { name: /Treino/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Pronto' }).click();

    await page.getByLabel('Minimizar player expandido').click();
    // The click on the track scrolled the page, and a scrolled page collapses the bar (the tab is then a single button)
    await openLibrary(page);
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await expect(page.getByRole('button', { name: /Treino/ })).toContainText('1');
  });

  test('LAYOUT-3 AC6: listas que não são playlist seguem com os três botões e o menu de antes', async ({ page }) => {
    await page.getByRole('button', { name: 'Ver todas as faixas de Top Hits' }).click();
    const title = TOP_HITS[0].title;
    const row = page.locator('main [role=button]').filter({ hasText: title }).first();
    await expect(row.locator('button')).toHaveCount(3);
    await row.getByRole('button', { name: `Mais ações de ${title}`, exact: true }).click();
    const sheet = page.getByRole('dialog', { name: `Ações de ${title}` });
    await expect(sheet.getByRole('button')).toHaveText(['Tocar a seguir', 'Adicionar à fila', 'Cancelar']);
  });

  test('tocar de novo na faixa já adicionada tira da playlist; renomear e apagar funcionam', async ({ page }) => {
    await page.getByRole('button', { name: 'Ver todas as faixas de Top Hits' }).click();
    await page.getByRole('button', { name: `Adicionar ${TOP_HITS[0].title} a uma playlist`, exact: true }).click();
    await page.getByRole('button', { name: 'Nova playlist' }).click();
    await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Casa');
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    // Tapping a playlist that already has the track takes it out
    await page.getByRole('button', { name: /Casa/ }).click();
    await expect(page.getByRole('button', { name: /Casa/ })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Pronto' }).click();

    await nav(page, 'Biblioteca').click();
    await page.getByRole('button', { name: /^Playlists/ }).click();
    await page.getByRole('button', { name: /Casa/ }).click();

    await page.getByRole('button', { name: 'Opções da playlist' }).click();
    await page.getByRole('button', { name: 'Renomear playlist' }).click();
    await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Sala');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala' })).toBeVisible();

    await page.getByRole('button', { name: 'Opções da playlist' }).click();
    await page.getByRole('button', { name: 'Apagar playlist' }).click();
    await page.getByRole('button', { name: 'Apagar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Playlists' })).toBeVisible();
    await expect(page.getByText('Crie uma playlist e adicione faixas')).toBeVisible();
  });
});

test.describe('catálogo fora do ar', () => {
  /** Makes /api/feed fail while `down.value` is true, and otherwise lets the normal stub answer. */
  const feedDown = async (page: import('@playwright/test').Page) => {
    const down = { value: true };
    await page.route('**/api/feed', (route) =>
      down.value
        ? route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Catálogo fora do ar' }) })
        : route.fallback()
    );
    return down;
  };

  test('a home abre com a última lista salva, avisa e atualiza quando o catálogo volta', async ({ page }) => {
    // beforeEach already loaded the home once with the catalog answering, so a copy is saved on the device.
    // The copy is written after the feed arrives: wait for it, or the catalog could go down before it exists.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('aurastream_feed_cache') !== null)).toBe(true);
    const down = await feedDown(page);
    await page.reload();

    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
    await expect(page.getByText(TOP_HITS[0].title).first()).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'mostrando a lista salva' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    down.value = false;
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByText('mostrando a lista salva')).toBeHidden();
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
  });

  test('sem lista salva, o erro aparece com "Tentar de novo" e a home carrega quando o catálogo volta', async ({ page }) => {
    // The feed of the first load is saved when it arrives: wait for it, or it could be saved again after the removal
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('aurastream_feed_cache'));
    const down = await feedDown(page);
    await page.reload();

    await expect(page.getByRole('alert')).toContainText('Catálogo fora do ar');
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeHidden();

    down.value = false;
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.locator('section[aria-label="Top Hits"]')).toBeVisible();
  });

  test('a cópia salva é a do último carregamento que deu certo', async ({ page }) => {
    // The copy is written when the feed arrives (beforeEach has loaded the home): wait for it, do not depend on another test
    await expect.poll(() => page.evaluate(() => localStorage.getItem('aurastream_feed_cache') !== null)).toBe(true);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('aurastream_feed_cache') ?? 'null'));
    expect(saved.feed.categories['top-hits'].tracks).toHaveLength(3);
    expect(typeof saved.savedAt).toBe('number');
  });
});


test.describe('cota diária de faixas novas', () => {
  test('os Ajustes mostram quantas faixas novas já foram trazidas hoje', async ({ page }) => {
    await stubApi(page, { usedToday: 12 });
    await page.reload();
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: /^Armazenamento/ }).click();
    await expect(page.getByTestId('daily-usage')).toHaveText('Faixas novas hoje: 12 de 30');
  });

  test('com a cota acabada a faixa toca a prévia e avisa o motivo', async ({ page }) => {
    // A real preview lasts 30 s: long enough for the answer about the quota to arrive while it plays
    await stubApi(page, { quotaExceeded: true, previewUrl: silentClip(20) });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await expect(page.getByText(/limite de faixas novas de hoje/).first()).toBeVisible();
  });
});

test('INV-UI-04: Ajustes > Aparência troca o esquema e lembra a escolha', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  const root = page.locator('html');
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: /^Aparência/ }).click();
  const group = page.getByRole('radiogroup', { name: 'Aparência' });
  await group.getByRole('radio', { name: 'Claro' }).click();
  await expect(root).toHaveClass(/scheme-light/);
  await page.reload();
  await expect(root).toHaveClass(/scheme-light/);
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  await page.getByRole('button', { name: /^Aparência/ }).click();
  await page.getByRole('radiogroup', { name: 'Aparência' }).getByRole('radio', { name: 'Escuro' }).click();
  await expect(root).not.toHaveClass(/scheme-light/);
});

test('INV-OBS-01/03: as chamadas levam os ids de rastreio e um erro não tratado é reportado com o código da sessão', async ({ page }) => {
  const requests = await stubApi(page);
  const headers: Record<string, string>[] = [];
  const reports: { kind: string; message: string; mode: string }[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/feed') headers.push(request.headers());
    if (url.pathname === '/api/report') reports.push(request.postDataJSON());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  expect(requests.some((r) => r.startsWith('/api/feed'))).toBe(true);
  expect(headers[0]['x-request-id']).toMatch(/^[0-9a-f]{10}$/);
  expect(headers[0]['x-session-id']).toMatch(/^[0-9a-f]{12}$/);

  // An error nobody handled: the app tells the server's log, once, however many times it happens
  await page.evaluate(() => {
    for (let i = 0; i < 3; i += 1) setTimeout(() => { throw new Error('falha de teste'); }, 0);
  });
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]).toMatchObject({ kind: 'error', message: expect.stringContaining('falha de teste'), mode: 'browser' });
});

test.describe('tocar na aba já aberta', () => {
  const scrollY = (page: import('@playwright/test').Page) => page.evaluate(() => Math.round(window.scrollY));
  const makeTall = (page: import('@playwright/test').Page) =>
    page.evaluate(() => {
      document.body.style.minHeight = '4000px';
      window.scrollTo(0, 1500);
    });

  test('INV-UI-07: rola ao topo com animação (não de um salto) e sem pedir nada à rede', async ({ page }) => {
    const requests = await stubApi(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await makeTall(page);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(1000);
    const before = requests.length;

    // Samples of the position as it travels, taken in the page's own frames, with the time of each one. How many frames
    // a headless browser draws per second varies with the machine (the CI runner draws fewer), so the test checks the
    // time the travel takes, not how many frames it was sampled in.
    const { samples, times } = await page.evaluate(
      () =>
        new Promise<{ samples: number[]; times: number[] }>((resolve) => {
          const seen: number[] = [];
          const when: number[] = [];
          const nav = [...document.querySelectorAll('nav button')].find((b) => b.textContent?.includes('Início')) as HTMLElement;
          nav.click();
          const tick = () => {
            seen.push(Math.round(window.scrollY));
            when.push(performance.now());
            if (window.scrollY > 0 && seen.length < 400) requestAnimationFrame(tick);
            else resolve({ samples: seen, times: when });
          };
          requestAnimationFrame(tick);
        })
    );
    expect(samples[samples.length - 1]).toBe(0);
    // Not a jump: the travel lasts a real time (the invariant says 450 to 750 ms; the slack is for slow machines)
    const travel = times[times.length - 1] - times[0];
    expect(travel).toBeGreaterThan(300);
    expect(travel).toBeLessThan(2500);
    expect(samples.length).toBeGreaterThan(3);
    // Never goes back down, starts gently (the first step is small) and brakes at the end (the last steps are small)
    expect(samples.every((value, i) => i === 0 || value <= samples[i - 1])).toBe(true);
    const steps = samples.slice(1).map((value, i) => samples[i] - value);
    const biggest = Math.max(...steps);
    expect(steps[0]).toBeLessThan(biggest / 2);
    expect(steps[steps.length - 2] ?? 0).toBeLessThan(biggest / 2);
    // Nothing is reloaded (the shared-cache lookup of the visible tracks is not part of the scroll)
    expect(requests.slice(before).filter((request) => !request.startsWith('/api/resolve'))).toEqual([]);
  });

  test('INV-UI-07: com "reduzir movimento" vai direto ao topo', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stubApi(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await makeTall(page);
    await nav(page, 'Início').click();
    await expect.poll(() => scrollY(page)).toBe(0);
  });

  test('INV-UI-07: com uma coleção aberta o toque só a fecha, como antes', async ({ page }) => {
    await stubApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Ver todas as faixas de Top Hits' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Top Hits' })).toBeVisible();
    await nav(page, 'Início').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  });
});

test.describe('cartões personalizados da home', () => {
  test('INV-HOME-01: o humor da hora aparece sem histórico, os favoritos entram com 5 curtidas e o cartão abre a lista', async ({ page }) => {
    // Evening: the mood is the Top Hits collection, which the stubbed feed has
    await page.clock.setFixedTime(new Date(2026, 9, 28, 20, 0, 0));
    await stubApi(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();

    const cards = page.locator('section[aria-label="Escolhidos para você"]');
    await expect(cards.getByRole('heading', { name: 'Escolhidos para você' })).toBeVisible();
    await expect(cards.locator('[data-mix]')).toHaveCount(1);
    // The old "top of Brazil" highlight is gone: the cards are the top of the home
    await expect(page.getByText('NO TOPO DO BRASIL AGORA')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Reproduzir Primeira Faixa$/ })).toHaveCount(0);
    const mood = cards.locator('[data-mix="mood"]');
    await expect(mood).toContainText('Para o momento');
    await expect(mood).toContainText('Para a noite');
    // Nothing to build the others from yet
    await expect(cards.locator('[data-mix="favorites"]')).toHaveCount(0);

    // Five favorites (the carousels of Top Hits and Classic Rock show three each)
    const hits = page.locator('section[aria-label="Top Hits"]');
    for (const hit of TOP_HITS.slice(0, 3)) await hits.getByRole('button', { name: `Favoritar ${hit.title}`, exact: true }).click();
    const rock = page.locator('section[aria-label="Classic Rock"]');
    await rock.getByRole('button', { name: /^Favoritar/ }).nth(0).click();
    await rock.getByRole('button', { name: /^Favoritar/ }).nth(1).click();
    await expect(cards.locator('[data-mix="favorites"]')).toBeVisible();

    // Open one: its page has the header, Reproduzir and Aleatório and the tracks; back returns to the home
    await cards.locator('[data-mix="favorites"]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Seus favoritos' })).toBeVisible();
    await expect(page.getByTestId('mix-page')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reproduzir', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aleatório' })).toBeVisible();
    await page.getByRole('button', { name: 'Início' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await expect(cards.locator('[data-mix="mood"]')).toBeVisible();
  });
});

test('INV-HOME-02: curtir faixas de um artista, sem tocar nada, pede os dados dele para o cartão "Feito para você"', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  const hits = page.locator('section[aria-label="Top Hits"]');
  // "Primeira Faixa" and "Segunda Faixa" are both by Artista Um; nothing is played
  const askedFor = page.waitForRequest((request) => request.url().includes('/api/search?artists=') && request.url().includes('Artista'));
  await hits.getByRole('button', { name: `Favoritar ${TOP_HITS[0].title}`, exact: true }).click();
  await hits.getByRole('button', { name: `Favoritar ${TOP_HITS[1].title}`, exact: true }).click();
  const request = await askedFor;
  expect(decodeURIComponent(request.url())).toContain('artists=Artista Um');
});

test('INV-UI-08: Ajustes é uma tela com seções (conta, tema, armazenamento, ajuda, sobre) e o OK volta ao app', async ({ page }) => {
  await stubApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir ajustes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajustes' });
  // Each section is on the page of its category (INV-UI-22); the account stays on the first screen
  await expect(dialog.getByRole('region', { name: 'Conta' })).toBeVisible();
  for (const [category, regions] of [[/^Aparência/, ['Tema']], [/^Armazenamento/, ['Armazenamento e dados']]] as const) {
    await dialog.getByRole('button', { name: category }).click();
    for (const name of regions) await expect(dialog.getByRole('region', { name })).toBeVisible();
    await dialog.getByRole('button', { name: 'Voltar para Ajustes' }).click();
  }
  await dialog.getByRole('button', { name: 'Ajuda e sobre' }).click();
  for (const name of ['Ajuda', 'Sobre']) await expect(dialog.getByRole('region', { name })).toBeVisible();
  await expect(page.getByTestId('app-version')).not.toBeEmpty();
  await expect(page.getByTestId('session-code')).not.toBeEmpty();
  await page.getByRole('button', { name: 'Fechar ajustes' }).click();
  await expect(dialog).toBeHidden();
});

test.describe('painel de administrador', () => {
  test('INV-ADMIN-01: quem não é administrador não vê a linha "Administração" em Ajustes', async ({ page }) => {
    await stubApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await expect(page.getByRole('button', { name: 'Ajuda e sobre' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Administração' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ajuda e sobre' }).click();
    await expect(page.getByTestId('app-version')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Administração' })).toHaveCount(0);
  });

  test('INV-ADMIN-02: o administrador abre o painel com a busca do YouTube, o uso por pessoa, o cache e a configuração', async ({ page }) => {
    await stubApi(page, { admin: true });
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: 'Administração' }).click();
    await page.getByRole('button', { name: 'Painel de administrador' }).click();
    const panel = page.getByRole('dialog', { name: 'Administração' });
    await expect(page.getByTestId('admin-youtube')).toContainText('Suspensa (quota)');
    await expect(page.getByTestId('admin-searches')).toHaveText('12');
    await expect(page.getByTestId('admin-cache')).toHaveText('120');
    // The same e-mail also appears in the daily-use section (INV-ADMIN-03): the faixas count is in this one
    await expect(panel.getByRole('region', { name: 'Uso por pessoa' }).getByText('ana@example.com')).toBeVisible();
    await expect(panel.getByText('9 de 30')).toBeVisible();
    await expect(panel.getByText('Aviso: service-key')).toBeVisible();
    // The feedback the people sent, with who sent it (INV-ADMIN-04)
    const feedback = panel.getByRole('region', { name: 'Feedback dos usuários' });
    await expect(feedback.getByTestId('admin-feedback-row')).toHaveCount(2);
    await expect(feedback.getByText('A busca some ao girar o aparelho')).toBeVisible();
    await expect(feedback.getByText('Algo não funciona')).toBeVisible();
    await expect(feedback.getByText('ana@example.com')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar administração' }).click();
    await expect(panel).toBeHidden();
  });

  test('INV-ADMIN-03: o administrador vê o uso diário por pessoa (dias ativos, sequência e última vez); quem não é administrador não vê nada disso', async ({ page }) => {
    await stubApi(page, { admin: true });
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: 'Administração' }).click();
    await page.getByRole('button', { name: 'Painel de administrador' }).click();
    const panel = page.getByRole('dialog', { name: 'Administração' });
    const section = panel.getByRole('region', { name: 'Frequência e Usuários Ativos' });
    // The chart: 14 days, today labelled, and the bar of a day says how many people opened the app
    await expect(section.getByTestId('admin-activity-chart').locator('[title]')).toHaveCount(14);
    await expect(section.getByTestId('admin-activity-chart').locator('[title="2026-10-29: 2 usuário(s)"]')).toHaveCount(1);
    const rows = section.getByTestId('admin-activity-row');
    await expect(rows).toHaveCount(2);
    // The first row is the most active person (ana), the second one felipe; the e-mail is the row label
    await expect(section.getByText('ana@example.com')).toBeVisible();
    // The row as the panel writes it now: days in the week and the month, and the streak (or the last day when there is none)
    await expect(rows.first()).toContainText('6/7 dias na semana · 21/30 no mês');
    await expect(rows.first()).toContainText('4 dias seguidos');
    await expect(rows.nth(1)).toContainText('2/7 dias na semana · 5/30 no mês');
    await expect(rows.nth(1)).toContainText('Último: 2026-10-27');
  });

  test('INV-ADMIN-03: abrir o app logado grava a linha do dia (uma por pessoa e dia)', async ({ page }) => {
    await stubApi(page);
    const write = page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('/rest/v1/app_days'));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    const request = await write;
    expect(request.url()).toContain('on_conflict=user_id,day');
    expect((await request.allHeaders())['prefer'] ?? '').toContain('ignore-duplicates');
    const body = JSON.parse(request.postData() ?? '[]') as { user_id: string; day: string }[];
    expect(body).toHaveLength(1);
    expect(body[0].day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test('INV-PLAY-26: o laboratório de segundo plano roda um caso, registra a saída e a volta do app e fecha parando tudo', async ({ page }) => {
    await stubApi(page, { admin: true });
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    await page.getByRole('button', { name: 'Administração' }).click();
    await page.getByRole('button', { name: 'Laboratório de segundo plano' }).click();
    const lab = page.getByRole('dialog', { name: 'Laboratório de segundo plano' });
    await expect(lab.getByRole('button', { name: /^A · Rádio/ })).toBeVisible();

    await lab.getByRole('button', { name: /^B · Só silêncio/ }).click();
    await lab.getByRole('switch', { name: /audioSession/ }).check();
    // The way of leaving the app must be chosen first: the report cannot tell it by itself
    await expect(lab.getByRole('button', { name: 'Iniciar caso B' })).toBeDisabled();
    await lab.getByRole('button', { name: 'Bloquear a tela (botão lateral)' }).click();
    await expect(lab.getByRole('button', { name: 'Iniciar caso B' })).toBeEnabled();
    await lab.getByRole('button', { name: 'Iniciar caso B' }).click();
    const report = lab.getByTestId('lab-report');
    await expect(report).toContainText('caso B: Só silêncio em loop');
    await expect(report).toContainText('opções: audioSession playback sim; mediaSession não');
    await expect(report).toContainText('saída: tela bloqueada (botão lateral)');
    await expect(report).toContainText('caso B iniciado no toque');
    await expect(report).toContainText(/áudio: (play\(\) aceito|evento playing)/);

    const setVisibility = (state: 'hidden' | 'visible') =>
      page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);
    await setVisibility('hidden');
    await expect(report).toContainText('SAIU DO APP');
    await setVisibility('visible');
    await expect(report).toContainText(/VOLTOU depois de \d+ s — áudio avançou/);

    await lab.getByRole('button', { name: 'Parar' }).click();

    // Case J: our own <video> element (no YouTube); an address that does not load shows up as an event in the report
    await lab.getByRole('button', { name: /^J · / }).click();
    await lab.getByRole('button', { name: 'Trocar de app (tela inicial)' }).click();
    await lab.getByRole('button', { name: 'Iniciar caso J' }).click();
    await expect(report).toContainText('caso J iniciado no toque');
    await expect(report).toContainText(/áudio: (play\(\) pedido|evento )/);
    await expect(lab.locator('video')).toHaveCount(1);
    await lab.getByRole('button', { name: 'Parar' }).click();
    await expect(lab.locator('video')).toHaveCount(0);

    await page.getByRole('button', { name: 'Fechar laboratório' }).click();
    await expect(lab).toBeHidden();
  });
});

test.describe('player expandido', () => {
  const openExpanded = async (page: Page, options: Parameters<typeof stubApi>[1] = {}) => {
    await stubApi(page, options);
    await page.goto('/');
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();
  };

  test('INV-UI-09: o player expandido não tem abas Capa/Frequência/Letra nem controle de volume', async ({ page }) => {
    await openExpanded(page);
    await expect(page.getByRole('button', { name: 'Minimizar player expandido' })).toBeVisible();
    for (const name of ['Capa', 'Frequência', 'Letra']) await expect(page.getByRole('button', { name: name, exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Volume da reprodução')).toHaveCount(0);
    await expect(page.getByLabel('Silenciar')).toHaveCount(0);
    await expect(page.getByAltText(/Capa do álbum/)).toBeVisible();
  });

  test('INV-UI-09: um botão só salva: o primeiro toque curte a faixa e abre a folha "Conteúdo salvo em:" com Músicas curtidas marcada e as playlists', async ({ page }) => {
    await openExpanded(page);
    await page.getByRole('button', { name: 'Salvar nos favoritos e em playlists' }).click();
    const sheet = page.getByRole('dialog', { name: 'Salvar em favoritos e playlists' });
    await expect(sheet.getByText('Conteúdo salvo em:')).toBeVisible();
    await expect(sheet.getByRole('button', { name: /Músicas curtidas/ })).toHaveAttribute('aria-pressed', 'true');
    // New playlist from the sheet puts the song in it right away
    await sheet.getByRole('button', { name: 'Nova playlist' }).click();
    await page.getByRole('textbox', { name: 'Nome da playlist' }).fill('Treino');
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await expect(sheet.getByRole('button', { name: /Treino/ })).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Pronto' }).click();
    // Saved now: the button says so, and the next tap manages instead of toggling
    await expect(page.getByRole('button', { name: 'Salvo: gerenciar favoritos e playlists' })).toBeVisible();
    await page.getByRole('button', { name: 'Salvo: gerenciar favoritos e playlists' }).click();
    await sheet.getByRole('button', { name: /Músicas curtidas/ }).click();
    await expect(sheet.getByRole('button', { name: /Músicas curtidas/ })).toHaveAttribute('aria-pressed', 'false');
  });

  test('INV-UI-10: o botão Letra (embaixo, à esquerda) põe a letra no lugar da capa; tocar numa linha pula para ela; tocar de novo volta à capa', async ({ page }) => {
    await openExpanded(page, { lyrics: true, previewUrl: silentClip(20) });
    await expect(page.getByAltText(/Capa do álbum/).first()).toBeVisible();
    const toggle = page.getByRole('button', { name: 'Letra', exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const lyrics = page.getByRole('region', { name: 'Letra da música' });
    await expect(lyrics.getByText('Terceira linha')).toBeVisible();
    // The cover shrinks to the header with the song and the save button; the controls stay
    await expect(page.getByRole('button', { name: 'Salvar nos favoritos e em playlists' })).toBeVisible();
    await expect(page.getByLabel('Linha do tempo da música')).toBeVisible();
    await lyrics.getByText('Terceira linha').click();
    await expect(lyrics.locator('[data-active]')).toHaveText('Terceira linha');
    await toggle.click();
    await expect(lyrics).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  test('INV-UI-10: o botão Fila (embaixo, à direita) mostra "Continue tocando" com as próximas faixas; tocar numa toca; tocar de novo volta à capa', async ({ page }) => {
    await openExpanded(page);
    const toggle = page.getByRole('button', { name: 'Fila de reprodução', exact: true });
    await toggle.click();
    const queue = page.getByRole('region', { name: 'Fila de reprodução' });
    await expect(queue.getByText('Continue tocando')).toBeVisible();
    await expect(queue.getByText('Segunda Faixa')).toBeVisible();
    await queue.getByRole('button', { name: /^Segunda Faixa/ }).click();
    // It plays now, so the list moves on: it no longer lists it among the next ones
    await expect(queue.getByRole('button', { name: /^Segunda Faixa/ })).toHaveCount(0);
    await expect(queue.getByRole('button', { name: /^Terceira Faixa/ })).toBeVisible();
    await toggle.click();
    await expect(queue).toBeHidden();
  });

  test('INV-UI-12: a fila se reordena pelas setas na alça e arrastando a alça; a faixa que toca não muda', async ({ page }) => {
    await openExpanded(page);
    await page.getByRole('button', { name: 'Fila de reprodução', exact: true }).click();
    const queue = page.getByRole('region', { name: 'Fila de reprodução' });
    const titles = () => queue.locator('li').evaluateAll((rows) => rows.map((row) => row.querySelector('button span span')?.textContent ?? ''));
    expect((await titles()).slice(0, 3)).toEqual(['Segunda Faixa', 'Terceira Faixa', 'Quarta Faixa']);

    // Keyboard: the handle takes ArrowDown / ArrowUp
    const handle = queue.getByRole('button', { name: 'Reordenar Segunda Faixa' });
    await handle.focus();
    await page.keyboard.press('ArrowDown');
    expect((await titles()).slice(0, 3)).toEqual(['Terceira Faixa', 'Segunda Faixa', 'Quarta Faixa']);
    await queue.getByRole('button', { name: 'Reordenar Segunda Faixa' }).focus();
    await page.keyboard.press('ArrowUp');
    expect((await titles()).slice(0, 3)).toEqual(['Segunda Faixa', 'Terceira Faixa', 'Quarta Faixa']);

    // Drag: the first row's handle two rows down
    const box = await queue.getByRole('button', { name: 'Reordenar Segunda Faixa' }).boundingBox();
    const rowHeight = (await queue.locator('li').first().boundingBox())!.height;
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2 + rowHeight * 1.2, { steps: 6 });
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2 + rowHeight * 2.1, { steps: 6 });
    await page.mouse.up();
    expect((await titles()).slice(0, 3)).toEqual(['Terceira Faixa', 'Quarta Faixa', 'Segunda Faixa']);

    // The playing track is still the first one: closing the queue shows it
    await page.getByRole('button', { name: 'Fila de reprodução', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Primeira Faixa', level: 2 }).last()).toBeVisible();
    await expect(queue).toBeHidden();
  });

  test('INV-UI-10: enquanto a letra é buscada nada aparece; o botão Letra surge só quando ela é encontrada', async ({ page }) => {
    await stubApi(page, { previewUrl: silentClip(20) });
    await page.route('https://lrclib.net/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify([{ syncedLyrics: '[00:00.00]Primeira linha\n[00:02.00]Segunda linha' }]) });
    });
    await page.goto('/');
    await page.locator('section[aria-label="Top Hits"] [role=button]').first().click();
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();
    await page.waitForTimeout(600);
    await expect(page.getByText(/Buscando a letra/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Letra', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Letra', exact: true })).toBeVisible({ timeout: 6000 });
  });

  test('sem letra disponível o botão Letra não aparece', async ({ page }) => {
    await openExpanded(page);
    await page.waitForTimeout(500);
    await expect(page.getByRole('button', { name: 'Letra', exact: true })).toHaveCount(0);
  });
});

test.describe('capas num ambiente que bloqueia o domínio do CDN', () => {
  test('INV-MEDIA-02: com o CDN acessível as capas carregam direto e o proxy não é usado', async ({ page }) => {
    const proxied: string[] = [];
    await stubApi(page, { dzcdnCovers: 'open', proxiedCovers: proxied });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await page.waitForTimeout(1200);
    expect(proxied).toEqual([]);
  });

  test('INV-MEDIA-02: com o domínio do CDN bloqueado as capas vêm pelo /api/media, e o aparelho passa a usar o proxy direto', async ({ page }) => {
    const proxied: string[] = [];
    await stubApi(page, { dzcdnCovers: 'blocked', proxiedCovers: proxied });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    // The covers that failed directly are asked of this site's proxy, and each one loads
    await expect.poll(() => proxied.length, { timeout: 8000 }).toBeGreaterThan(1);
    expect(proxied.every((url) => /^https:\/\/e-cdns-images\.dzcdn\.net\//.test(url))).toBe(true);
    await expect(page.locator('img[src^="/api/media?kind=image"]').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('aurastream_images_via_proxy'))).toBe('1');

    // Next time the device goes straight to the proxy: no cover is requested from the blocked domain
    const direct: string[] = [];
    page.on('requestfailed', (request) => { if (request.url().includes('dzcdn.net')) direct.push(request.url()); });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await page.waitForTimeout(1200);
    expect(direct).toEqual([]);
  });
});

test.describe('ARTISTA-1: paginação das mais tocadas do artista', () => {
  const openArtist = async (page: Page) => {
    await nav(page, 'Buscar').click();
    const box = page.getByRole('searchbox', { name: 'Buscar' });
    await box.fill('artista');
    await box.press('Enter');
    await page.locator('section[aria-label="Artistas"]').getByRole('button', { name: 'Artista Teste' }).click();
    await expect(page.getByTestId('artist-page')).toBeVisible();
  };
  const rows = (page: Page) => page.locator('section[aria-label="Músicas mais tocadas"] h3');
  const more = (page: Page) => page.getByRole('button', { name: 'Mostrar mais' });
  const name = (n: number) => `Mais Tocada ${String(n).padStart(2, '0')}`;
  const names = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => name(from + i));
  const upcoming = async (page: Page) => {
    await page.getByRole('button', { name: /Abrir player expandido/ }).click();
    await page.getByRole('button', { name: 'Fila de reprodução', exact: true }).click();
    return page.getByRole('region', { name: 'Fila de reprodução' }).locator('li');
  };

  test('AC1 INV-CAT-08: a página abre com 5 músicas, pedindo só a primeira página', async ({ page }) => {
    const asked = await pagedArtistTop(page);
    await openArtist(page);
    await expect(rows(page)).toHaveText(names(1, 5));
    expect([...new Set(asked)]).toEqual([0]);
  });

  test('AC2 INV-CAT-08: "Mostrar mais" mostra 10 a mais e só busca a página seguinte quando as buscadas não bastam', async ({ page }) => {
    const asked = await pagedArtistTop(page);
    const lookedUp: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/api/resolve') return;
      lookedUp.push(...(request.postDataJSON()?.lookup ?? []).map((item: { id: string }) => item.id));
    });
    await openArtist(page);

    await more(page).click();
    await expect(rows(page)).toHaveText(names(1, 15));
    expect(asked.filter((index) => index > 0)).toEqual([]);

    await more(page).click();
    await expect(rows(page)).toHaveText(names(1, 25));
    expect(asked.filter((index) => index > 0)).toEqual([20]);

    await more(page).click();
    await expect(rows(page)).toHaveText(names(1, 35));
    expect(asked.filter((index) => index > 0)).toEqual([20]);

    // Every track fetched is looked up in the shared cache, also the ones beyond the first 40 rows
    await more(page).click();
    await expect.poll(() => lookedUp).toContain('deezer-1045');
  });

  test('AC3 INV-CAT-08: no fim o botão some e a música repetida entre páginas aparece uma vez', async ({ page }) => {
    await pagedArtistTop(page);
    await openArtist(page);
    for (const count of [15, 25, 35, 45]) {
      await more(page).click();
      await expect(rows(page)).toHaveCount(count);
    }
    await expect(rows(page)).toHaveText(names(1, 45));
    await expect(more(page)).toHaveCount(0);
  });

  test('AC3 INV-CAT-08: artista com até 5 músicas não mostra o botão', async ({ page }) => {
    await openArtist(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(more(page)).toHaveCount(0);
  });

  test('AC4 INV-CAT-08: falha na página seguinte mantém a lista, avisa e deixa tentar de novo', async ({ page }) => {
    const asked = await pagedArtistTop(page, { failOnce: 20 });
    await openArtist(page);
    await more(page).click();
    await more(page).click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível carregar mais músicas');
    await expect(rows(page)).toHaveText(names(1, 15));

    await more(page).click();
    await expect(rows(page)).toHaveText(names(1, 25));
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(asked.filter((index) => index > 0)).toEqual([20, 20]);
  });

  test('AC5 INV-CAT-08: Reproduzir usa as 20 da primeira página, com 5 na tela', async ({ page }) => {
    await pagedArtistTop(page);
    await openArtist(page);
    await expect(rows(page)).toHaveCount(5);
    await page.getByRole('button', { name: 'Reproduzir', exact: true }).click();
    const queue = await upcoming(page);
    await expect(queue).toHaveCount(19);
    await expect(queue.last()).toContainText(name(20));
  });

  test('AC5 INV-CAT-08: Aleatório usa as 20 da primeira página, mesmo com mais já buscadas', async ({ page }) => {
    await pagedArtistTop(page);
    await openArtist(page);
    await more(page).click();
    await more(page).click();
    await expect(rows(page)).toHaveCount(25);
    // A fixed draw: the 11th of the 20 (with the 39 fetched it would be the 20th of them)
    await page.evaluate(() => { Math.random = () => 0.5; });
    await page.getByRole('button', { name: 'Aleatório' }).click();
    await expect(page.getByRole('button', { name: new RegExp(`Abrir player expandido para ${name(11)}`) })).toBeVisible();
    const queue = await upcoming(page);
    await expect(queue).toHaveCount(9);
    await expect(queue.last()).toContainText(name(20));
  });

  test('AC6 INV-CAT-08: tocar numa música segue a lista buscada até ali, começando nela', async ({ page }) => {
    await pagedArtistTop(page);
    await openArtist(page);
    await more(page).click();
    await more(page).click();
    await expect(rows(page)).toHaveCount(25);
    await page.getByRole('heading', { name: name(18) }).click();
    await expect(page.getByRole('button', { name: new RegExp(`Abrir player expandido para ${name(18)}`) })).toBeVisible();
    const queue = await upcoming(page);
    await expect(queue).toHaveCount(21);
    await expect(queue.first()).toContainText(name(19));
    await expect(queue.last()).toContainText(name(39));
  });

  test('AC7 INV-CAT-08: álbuns, artistas semelhantes e a rádio seguem iguais depois de mostrar mais', async ({ page }) => {
    await pagedArtistTop(page);
    await openArtist(page);
    await more(page).click();
    await more(page).click();
    await expect(rows(page)).toHaveCount(25);
    await expect(page.locator('section[aria-label="Álbuns"]').getByRole('button')).toHaveCount(1);
    await expect(page.locator('section[aria-label="Artistas semelhantes"]').getByRole('button', { name: 'Artista Parecido' })).toBeVisible();
    await page.getByRole('button', { name: 'Iniciar rádio de Artista Teste' }).click();
    await expect(page.getByRole('button', { name: /Abrir player expandido para Faixa do Rádio do Artista/ })).toBeVisible();
  });
});

test.describe('Ajustes por categorias', () => {
  const open = async (page: import('@playwright/test').Page) => {
    await page.getByRole('button', { name: 'Abrir ajustes' }).click();
    return page.getByRole('dialog', { name: 'Ajustes' });
  };
  const category = (dialog: import('@playwright/test').Locator, name: string) => dialog.getByRole('button', { name: new RegExp(`^${name}`) });
  const rows = (dialog: import('@playwright/test').Locator) => dialog.locator('[data-settings-row]');
  const back = (dialog: import('@playwright/test').Locator) => dialog.getByRole('button', { name: 'Voltar para Ajustes' });

  for (const admin of [false, true]) {
    test(`INV-UI-22 AC1: a primeira tela mostra só as categorias e cabe sem rolar no iPhone 11${admin ? ' (administrador)' : ''}`, async ({ page }) => {
      await stubApi(page, { admin, usedToday: 12 });
      await page.goto('/');
      const dialog = await open(page);
      // O iPhone 11: recorte em cima e indicador de início embaixo
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--safe-top', '48px');
        document.documentElement.style.setProperty('--safe-bottom', '34px');
      });
      const names = ['Aparência', 'Reprodução', 'Armazenamento', 'Ajuda e sobre', ...(admin ? ['Administração'] : []), 'Sair'];
      await expect(rows(dialog)).toHaveCount(names.length);
      for (const [index, name] of names.entries()) await expect(rows(dialog).nth(index)).toContainText(name);
      await expect(dialog.getByRole('region', { name: 'Conta' })).toBeVisible();
      for (const test of ['playback-log', 'app-version', 'session-code', 'daily-usage']) await expect(dialog.getByTestId(test)).toHaveCount(0);
      await expect(dialog.getByRole('radio')).toHaveCount(0);
      await expect(dialog.getByRole('switch')).toHaveCount(0);
      expect(await dialog.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    });
  }

  test('INV-UI-22 AC2: cada categoria abre a sua página e volta para Ajustes; as linhas mostram o valor atual', async ({ page }) => {
    await stubApi(page, { usedToday: 12 });
    await page.goto('/');
    const dialog = await open(page);
    await expect(category(dialog, 'Aparência')).toContainText('Automático');
    await expect(category(dialog, 'Armazenamento')).toContainText('12 de 30');
    for (const name of ['Aparência', 'Reprodução', 'Armazenamento', 'Ajuda e sobre']) {
      await category(dialog, name).click();
      await expect(dialog.getByRole('heading', { level: 2, name })).toBeVisible();
      await back(dialog).click();
      await expect(dialog.getByRole('heading', { level: 2, name: 'Ajustes' })).toBeVisible();
    }
    await category(dialog, 'Aparência').click();
    await dialog.getByRole('radio', { name: 'Clássico Azul' }).click();
    await back(dialog).click();
    await expect(category(dialog, 'Aparência')).toContainText('Clássico Azul');
    // Fechar numa página e reabrir começa na primeira tela
    await category(dialog, 'Reprodução').click();
    await dialog.getByRole('button', { name: 'Fechar ajustes' }).click();
    await open(page);
    await expect(dialog.getByRole('heading', { level: 2, name: 'Ajustes' })).toBeVisible();
  });

  test('INV-UI-22 AC3: cada página tem os seus itens', async ({ page }) => {
    await stubApi(page, { admin: true, usedToday: 12 });
    await page.goto('/');
    const dialog = await open(page);
    await category(dialog, 'Aparência').click();
    await expect(dialog.getByRole('radiogroup', { name: 'Tema' })).toBeVisible();
    await expect(dialog.getByRole('radiogroup', { name: 'Aparência' })).toBeVisible();
    await back(dialog).click();
    await category(dialog, 'Reprodução').click();
    await expect(dialog.getByRole('switch', { name: 'Reprodução automática' })).toBeVisible();
    await expect(dialog.getByText('músicas parecidas continuam tocando')).toBeVisible();
    await back(dialog).click();
    await category(dialog, 'Armazenamento').click();
    await expect(dialog.getByRole('button', { name: 'Gerenciar cache local' })).toBeVisible();
    await expect(dialog.getByTestId('daily-usage')).toHaveText('Faixas novas hoje: 12 de 30');
    await back(dialog).click();
    await category(dialog, 'Ajuda e sobre').click();
    await expect(dialog.getByRole('button', { name: 'Diagnóstico de reprodução' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Enviar feedback' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /instala/i })).toBeVisible();
    await expect(dialog.getByTestId('app-version')).not.toBeEmpty();
    await expect(dialog.getByTestId('session-code')).not.toBeEmpty();
  });

  test('INV-UI-22 AC6: as linhas têm o mesmo desenho, seta só quando abrem algo e nenhum divisor sobrando', async ({ page }) => {
    await stubApi(page, { usedToday: 12 });
    await page.goto('/');
    const dialog = await open(page);
    const chevrons = () =>
      rows(dialog).evaluateAll((all) => all.map((row) => [row.querySelector('[data-row-label]')!.textContent, Boolean(row.querySelector('[data-row-chevron]'))]));
    const check = async () => {
      // Toda linha tem ícone e rótulo
      expect(await rows(dialog).evaluateAll((all) => all.every((row) => row.querySelector('svg') && row.querySelector('[data-row-label]')))).toBe(true);
      // Nenhum filho vazio ou escondido numa lista: era o que deixava o divisor sobrando
      expect(
        await dialog.locator('.divide-y').evaluateAll((lists) => lists.every((list) => [...list.children].every((child) => (child as HTMLElement).offsetHeight > 0)))
      ).toBe(true);
    };
    await check();
    expect((await chevrons()).map(([, chevron]) => chevron)).toEqual([true, true, true, true, false]);
    await category(dialog, 'Armazenamento').click();
    await check();
    expect(await chevrons()).toEqual([['Gerenciar cache local', true], ['Faixas novas hoje: 12 de 30', false]]);
    await back(dialog).click();
    await category(dialog, 'Ajuda e sobre').click();
    await check();
    expect((await chevrons()).filter(([, chevron]) => !chevron).map(([label]) => label)).toEqual(['Versão', 'Sessão']);
  });

  test('INV-UI-23 AC4 AC5: no celular o Modo TV não aparece e um "Ativado" antigo deixa de valer', async ({ page }) => {
    await stubApi(page);
    await page.addInitScript(() => localStorage.setItem('aurastream_tv_mode', 'on'));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/tv-perf/);
    const dialog = await open(page);
    await category(dialog, 'Aparência').click();
    await expect(dialog.getByRole('radiogroup', { name: 'Tema' })).toBeVisible();
    const tv = dialog.getByRole('radiogroup', { name: 'Modo TV e desempenho' });
    await expect(tv).toHaveCount(0);
    // Janela deitada e grande: aparece, e a escolha guardada volta a valer
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(tv.getByRole('radio', { name: 'Ativado', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveClass(/tv-perf/);
    // Deitada mas baixa: some
    await page.setViewportSize({ width: 1000, height: 550 });
    await expect(tv).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveClass(/tv-perf/);
  });

  test('INV-ADMIN-01 AC7: a categoria Administração é só do administrador e leva ao painel e ao laboratório', async ({ page }) => {
    await stubApi(page, { admin: true });
    await page.goto('/');
    const dialog = await open(page);
    await category(dialog, 'Administração').click();
    await expect(dialog.getByRole('button', { name: 'Painel de administrador' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Laboratório de segundo plano' })).toBeVisible();
  });
});

test.describe('BUSCA-1: busca enquanto digita', () => {
  const box = (page: Page) => page.getByRole('searchbox', { name: 'Buscar' });
  const results = (page: Page) => page.getByRole('region', { name: 'Resultados da busca' });
  const recent = (page: Page) => page.getByRole('region', { name: 'Buscas recentes' });
  const grid = (page: Page) => page.getByRole('heading', { name: 'Explorar tudo' });
  const cancel = (page: Page) => page.getByRole('button', { name: 'Cancelar', exact: true });
  const asked = (query: string) => apiRequests.filter((r) => r.startsWith(`/api/search?q=${encodeURIComponent(query)}&index=0`)).length;
  const textRequests = () => apiRequests.filter((r) => /^\/api\/search\?(q|artists|podcasts)=/.test(r));
  const open = async (page: Page) => { await nav(page, 'Buscar').click(); };

  test('AC1 INV-SEARCH-01: o foco mostra Cancelar e a grade sem recentes; com recentes mostra a lista; Cancelar volta à grade', async ({ page }) => {
    await open(page);
    await expect(cancel(page)).toHaveCount(0);
    await box(page).focus();
    await expect(cancel(page)).toBeVisible();
    await expect(grid(page)).toBeVisible();

    await box(page).fill('artista');
    await results(page).getByRole('button', { name: /Artista Teste/ }).click();
    await page.getByRole('banner').getByRole('button', { name: 'Buscar' }).click();
    await cancel(page).click();
    await expect(box(page)).toHaveValue('');
    await expect(cancel(page)).toHaveCount(0);
    await expect(grid(page)).toBeVisible();

    await box(page).focus();
    await expect(recent(page)).toBeVisible();
    await expect(grid(page)).toBeHidden();
    await cancel(page).click();
    await expect(grid(page)).toBeVisible();
  });

  test('AC2 INV-SEARCH-02: com 2 letras e uma pausa busca sozinho, numa lista única com tipo; artistas primeiro; uma letra ou cada tecla não pedem nada', async ({ page }) => {
    await open(page);
    await box(page).fill('z');
    await page.waitForTimeout(700);
    expect(textRequests()).toEqual([]);

    await box(page).fill('');
    await box(page).pressSequentially('zen eletrohits', { delay: 40 });
    await expect(results(page)).toBeVisible();
    expect(textRequests().sort()).toEqual([
      '/api/search?artists=zen%20eletrohits',
      '/api/search?podcasts=zen%20eletrohits',
      '/api/search?q=zen%20eletrohits&index=0'
    ]);
    const rows = results(page).getByRole('button');
    await expect(rows.first()).toContainText('Artista Teste');
    await expect(rows.first()).toContainText('Artista');
    for (const [name, type] of [['Summer Eletrohits 2020', 'Álbum'], ['Playlist Verão', 'Playlist'], ['zen eletrohits - Ao Vivo', 'Música'], ['Despertar Zen', 'Podcast']]) {
      const row = results(page).getByRole('button', { name: new RegExp(name) });
      await expect(row).toContainText(type);
      await expect(row.locator('img')).toHaveCount(1);
    }

    // A show and an album open from the list, and the way back returns to it
    await results(page).getByRole('button', { name: /Despertar Zen/ }).click();
    await expect(page.getByTestId('podcast-page')).toBeVisible();
    await page.getByRole('banner').getByRole('button', { name: 'Buscar' }).click();
    await results(page).getByRole('button', { name: /Summer Eletrohits 2020/ }).click();
    await expect(page.getByTestId('album-page')).toBeVisible();
    await page.getByRole('banner').getByRole('button', { name: 'Buscar' }).click();
    await expect(results(page)).toBeVisible();
  });

  test('AC3 INV-SEARCH-03: a resposta de um texto que já mudou é ignorada e o mesmo texto não é pedido de novo', async ({ page }) => {
    await page.route('**/api/search?q=lento*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ tracks: [{ id: 'deezer-9', title: 'Resposta Atrasada', artist: 'A', album: 'B', duration: 1, coverUrl: '', style: '', categoryId: 'web', sources: { localUrl: '' } }], total: 1, nextIndex: null, albums: [] }) }).catch(() => undefined);
    });
    await open(page);
    const sent = page.waitForRequest((r) => r.url().includes('q=lento'));
    await box(page).fill('lento');
    await sent;
    await box(page).fill('rapido');
    await expect(results(page).getByRole('button', { name: /rapido - Ao Vivo/ })).toBeVisible();
    await page.waitForTimeout(1600);
    await expect(page.getByText('Resposta Atrasada')).toHaveCount(0);

    await box(page).fill('outro');
    await expect(results(page).getByRole('button', { name: /outro - Ao Vivo/ })).toBeVisible();
    await box(page).fill('rapido');
    await expect(results(page).getByRole('button', { name: /rapido - Ao Vivo/ })).toBeVisible();
    await page.waitForTimeout(700);
    expect(asked('rapido')).toBe(1);
  });

  test('AC4 INV-SEARCH-04: falha avisa e deixa tentar de novo; sem resultado diz que não encontrou', async ({ page }) => {
    let fail = true;
    await page.route('**/api/search?q=falha*', (route) => (fail ? route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"Não foi possível buscar agora"}' }) : route.fallback()));
    await page.route('**/api/search?q=nada*', (route) => route.fulfill({ contentType: 'application/json', body: '{"tracks":[],"total":0,"nextIndex":null,"albums":[]}' }));
    await page.route('**/api/search?artists=nada*', (route) => route.fulfill({ contentType: 'application/json', body: '{"artists":[]}' }));
    await open(page);
    await box(page).fill('falha');
    await expect(page.getByRole('alert')).toContainText('Não foi possível buscar agora');
    fail = false;
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(results(page).getByRole('button', { name: /falha - Ao Vivo/ })).toBeVisible();

    await box(page).fill('nada');
    await expect(page.getByText('Nada encontrado para "nada".')).toBeVisible();
  });

  test('AC5 INV-SEARCH-05: Enter mostra os resultados completos com "carregar mais", sem repetir o pedido já feito', async ({ page }) => {
    const track = (n: number) => ({ id: `deezer-${n}`, title: `Longa ${n}`, artist: 'A', album: 'B', duration: 1, coverUrl: '', style: '', categoryId: 'web', sources: { localUrl: '' } });
    const pages: string[] = [];
    await page.route('**/api/search?q=longa*', (route) => {
      const index = Number(new URL(route.request().url()).searchParams.get('index'));
      pages.push(String(index));
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ tracks: index === 0 ? [track(1), track(2)] : [track(3)], total: 3, nextIndex: index === 0 ? 2 : null, albums: [] }) });
    });
    await open(page);
    await box(page).fill('longa');
    await expect(results(page)).toBeVisible();
    await box(page).press('Enter');
    await expect(page.getByRole('heading', { name: 'Músicas Encontradas' })).toBeVisible();
    await expect(page.getByText('Longa 3')).toBeVisible();
    expect(pages).toEqual(['0', '2']);
    // No submit button beside the box any more
    await expect(page.getByRole('banner').getByRole('button', { name: 'Buscar', exact: true })).toHaveCount(0);
  });

  test('AC6 INV-SEARCH-06: o que se abre ou toca pela busca vira recente, por conta, com X e "Limpar buscas recentes"', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('aurastream_recent_searches', '["termo antigo"]'));
    await page.reload();
    await open(page);
    await box(page).focus();
    await expect(recent(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('aurastream_recent_searches'))).toBeNull();

    // A track played from the list, then an artist opened from the full results
    await box(page).fill('zen');
    await results(page).getByRole('button', { name: /zen - Ao Vivo/ }).click();
    await expect(page.getByRole('button', { name: /Abrir player expandido para zen - Ao Vivo/ })).toBeVisible();
    await box(page).press('Enter');
    await page.locator('section[aria-label="Artistas"]').getByRole('button', { name: 'Artista Teste' }).click();
    await page.getByRole('banner').getByRole('button', { name: 'Buscar' }).click();
    await box(page).fill('');

    const rows = recent(page).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Artista Teste');
    await expect(rows.nth(1)).toContainText('zen - Ao Vivo');
    await expect(rows.nth(1).locator('img')).toHaveCount(1);
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('aurastream_recent_items')));
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^aurastream_recent_items:.+/);

    await page.reload();
    await open(page);
    await box(page).focus();
    await expect(rows).toHaveCount(2);
    // A recent song plays and moves to the top; a recent artist opens its page
    await recent(page).getByRole('button', { name: /^zen - Ao Vivo/ }).click();
    await expect(page.getByRole('button', { name: /Abrir player expandido para zen - Ao Vivo/ })).toBeVisible();
    await expect(rows.nth(0)).toContainText('zen - Ao Vivo');
    await recent(page).getByRole('button', { name: /^Artista Teste/ }).click();
    await expect(page.getByTestId('artist-page')).toBeVisible();
    await page.getByRole('banner').getByRole('button', { name: 'Buscar' }).click();
    await expect(rows.nth(0)).toContainText('Artista Teste');
    await recent(page).getByRole('button', { name: 'Remover Artista Teste do histórico' }).click();
    await expect(rows).toHaveCount(1);
    await recent(page).getByRole('button', { name: 'Limpar buscas recentes' }).click();
    await expect(recent(page)).toHaveCount(0);
    await expect(grid(page)).toBeVisible();

    // Tapping the song already loaded, in the full results, counts too
    await box(page).fill('zen');
    await box(page).press('Enter');
    const row = page.locator('section[aria-label="Músicas Encontradas"]').getByText('zen - Ao Vivo');
    await row.click();
    await expect(page.getByRole('button', { name: /Abrir player expandido para zen - Ao Vivo/ })).toBeVisible();
    await box(page).fill('');
    await recent(page).getByRole('button', { name: 'Limpar buscas recentes' }).click();
    await box(page).fill('zen');
    await box(page).press('Enter');
    await row.click();
    await box(page).fill('');
    await expect(rows).toHaveCount(1);
  });

  test('AC7 INV-SEARCH-07: não há fileira de gêneros e a grade continua', async ({ page }) => {
    await open(page);
    await expect(grid(page)).toBeVisible();
    await expect(page.getByRole('group', { name: 'Sugestões de busca' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Alternativo 2000', exact: true })).toHaveCount(0);
  });

  test('AC8 INV-SEARCH-08: digitar, dar Enter e abrir artista não gasta busca do YouTube', async ({ page }) => {
    await open(page);
    await box(page).fill('artista');
    await expect(results(page)).toBeVisible();
    await box(page).press('Enter');
    await page.locator('section[aria-label="Artistas"]').getByRole('button', { name: 'Artista Teste' }).click();
    await expect(page.getByTestId('artist-page')).toBeVisible();
    await page.waitForTimeout(500);
    // A lookup of the shared cache is a POST with no query string; only a GET with one could spend a search
    expect(apiRequests.filter((r) => r.startsWith('/api/resolve?'))).toEqual([]);
  });
});
