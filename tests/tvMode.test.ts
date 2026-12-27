import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTvModeOffered, shouldUseLightweightGraphics } from '../src/utils/tvMode';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
const TV = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36';

test('INV-UI-23 AC4: o Modo TV só é oferecido em navegador de TV ou em janela deitada de pelo menos 900x600', () => {
  assert.equal(isTvModeOffered({ userAgent: TV, width: 414, height: 896 }), true);
  assert.equal(isTvModeOffered({ userAgent: DESKTOP, width: 900, height: 600 }), true);
  assert.equal(isTvModeOffered({ userAgent: DESKTOP, width: 1280, height: 720 }), true);
  assert.equal(isTvModeOffered({ userAgent: IPHONE, width: 414, height: 896 }), false);
  assert.equal(isTvModeOffered({ userAgent: IPHONE, width: 896, height: 414 }), false);
  assert.equal(isTvModeOffered({ userAgent: DESKTOP, width: 899, height: 700 }), false);
  assert.equal(isTvModeOffered({ userAgent: DESKTOP, width: 1200, height: 599 }), false);
  // Deitada: nem em pé nem quadrada
  assert.equal(isTvModeOffered({ userAgent: DESKTOP, width: 1024, height: 1366 }), false);
  assert.equal(isTvModeOffered({ userAgent: DESKTOP, width: 900, height: 900 }), false);
});

test('INV-UI-23 AC5: onde o Modo TV não é oferecido, a escolha guardada é ignorada e vale o automático', () => {
  const phone = { userAgent: IPHONE, width: 414, height: 896, hoverFine: false, reducedMotion: false };
  assert.equal(shouldUseLightweightGraphics({ ...phone, preference: 'on' }), false);
  // "Desativado" também é ignorado: o automático liga com "reduzir movimento"
  assert.equal(shouldUseLightweightGraphics({ ...phone, reducedMotion: true, preference: 'off' }), true);
  // Onde é oferecido, a escolha continua valendo
  assert.equal(shouldUseLightweightGraphics({ ...phone, userAgent: DESKTOP, width: 1280, height: 720, hoverFine: true, preference: 'on' }), true);
});
