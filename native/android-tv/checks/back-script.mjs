// R-2 (AC4): runs NavigationPolicy.BACK_SCRIPT in Chromium against pages built like the app's sheets (src/components).
// Needs the root `npm ci` (Playwright) and a JDK.  node native/android-tv/checks/back-script.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'back-'));
let script;
try {
  execFileSync('javac', ['-d', out, join(here, '../app/src/main/java/app/aurastream/tv/NavigationPolicy.java'), join(here, 'NavigationPolicyTest.java')]);
  script = execFileSync('java', ['-cp', out, 'NavigationPolicyTest', '--back-script'], { encoding: 'utf8' });
} finally {
  rmSync(out, { recursive: true, force: true });
}

const LAYER = 'position:fixed;inset:0';
const button = (name, attrs = '') => `<button data-name="${name}" ${attrs}>${name}</button>`;
/** A sheet the way the app builds most of them: the backdrop closes, the panel stops the click. */
const sheet = (id, inside, z = 60, role = 'dialog') =>
  `<div id="${id}" data-close style="${LAYER};z-index:${z}"><div role="${role}" data-stop style="width:200px;height:200px">${inside}</div></div>`;

/** `closes`: id of the only element removed. `clicked`: the only buttons clicked. */
const cases = [
  { name: 'nothing open, page has nothing to leave: exit', html: button('Apagar'), stays: false },
  { name: 'nothing open, page handles GoBack: stay', html: '', handles: true, stays: true },
  { name: 'Mais ações (TrackActionsSheet): Cancelar', html: sheet('a', button('Tocar a seguir') + button('Cancelar')), closes: 'a', clicked: ['Cancelar'] },
  { name: 'Salvar em playlists: Pronto', html: sheet('a', button('Pronto') + button('Nova playlist')), closes: 'a', clicked: ['Pronto'] },
  { name: 'Importar do Spotify, Criar com IA: the "Fechar" label', html: `<div id="a" style="${LAYER};z-index:50" role="dialog">${button('Remover')}${button('x', 'data-closes="a" aria-label="Fechar"')}</div>`, closes: 'a', clicked: ['x'] },
  { name: 'Opções da playlist: "Cancelar convite" is never taken for "Cancelar"', html: sheet('a', button('Excluir playlist') + button('Cancelar convite') + button('Cancelar')), closes: 'a', clicked: ['Cancelar'] },
  { name: 'confirmation above a sheet: only it closes, nothing confirmed', html: sheet('b', button('Cancelar'), 70, 'alertdialog').replace('</div></div>', `${button('Apagar')}</div></div>`) + sheet('a', button('Cancelar'), 60), closes: 'b', clicked: ['Cancelar'] },
  { name: 'Opções da faixa: the dialog is its own backdrop', html: `<div id="a" role="dialog" data-close style="${LAYER};z-index:50">${button('Ver artista')}</div>`, closes: 'a', clicked: [] },
  { name: 'sheet with no close button: the backdrop', html: sheet('a', button('Excluir')), closes: 'a', clicked: [] },
  { name: 'player "⋯" menu: its backdrop', html: `<div style="position:relative"><div id="a" data-close style="${LAYER};z-index:20"></div><div role="menu" data-of="a" style="position:absolute;width:100px;height:100px;z-index:30">${button('15 minutos')}</div></div>`, closes: 'a', clicked: [] },
  { name: 'dialog that cannot be closed: stay, click nothing', html: `<div><div role="dialog">${button('Excluir')}</div></div>`, clicked: [] },
  { name: 'page that closes one level by itself: only the key, nothing clicked here', html: sheet('a', button('Cancelar')), declares: true, handles: true, clicked: [] },
  { name: 'page that closes one level by itself, first screen: exit', html: '', declares: true, stays: false, clicked: [] },
  { name: 'hidden dialog does not count', html: `<div role="dialog" style="display:none">${button('Cancelar')}</div>`, stays: false, clicked: [] }
];

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
let failed = 0;
try {
  for (const test of cases) {
    const page = await browser.newPage();
    await page.setContent(`<body>${test.html}</body>`);
    await page.evaluate((handles) => {
      window.clicked = [];
      document.addEventListener('click', (event) => {
        const el = event.target;
        if (el.dataset.name) window.clicked.push(el.dataset.name);
        const id = el.dataset.closes ?? (el.hasAttribute('data-close') ? el.id : null);
        if (!id) return;
        const target = document.getElementById(id);
        document.querySelector(`[data-of="${id}"]`)?.remove();
        target.remove();
      });
      // A click inside the panel does not reach the backdrop
      document.querySelectorAll('[data-stop]').forEach((panel) => panel.addEventListener('click', (event) => {
        if (event.target.dataset.name) window.clicked.push(event.target.dataset.name);
        if (/^(Cancelar|Pronto)$/.test(event.target.dataset.name ?? '')) panel.parentElement.remove();
        event.stopPropagation();
      }));
      if (handles) window.addEventListener('keydown', (event) => event.key === 'GoBack' && event.preventDefault());
    }, test.handles ?? false);
    if (test.declares) await page.evaluate(() => (document.documentElement.dataset.tvBack = 'page'));
    const before = await page.evaluate(() => [...document.querySelectorAll('[id]')].map((e) => e.id));
    const stays = await page.evaluate(script);
    const after = await page.evaluate(() => [...document.querySelectorAll('[id]')].map((e) => e.id));
    const got = { stays, closed: before.filter((id) => !after.includes(id)), clicked: await page.evaluate(() => window.clicked) };
    const want = { stays: test.stays ?? true, closed: test.closes ? [test.closes] : [], clicked: test.clicked ?? [] };
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} R-2 AC4 ${test.name}${ok ? '' : ` ${JSON.stringify(got)}`}`);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`${cases.length} tests, ${failed} failed`);
process.exit(failed ? 1 : 0);
