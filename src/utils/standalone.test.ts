import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isEditableTarget,
  isIosStandalone,
  startStandalone,
  viewportWithoutCover,
  type StandaloneSignals
} from './standalone.js';

test('INV-UI-15: reconhece iOS em display-mode: standalone ou navigator.standalone', () => {
  const iphoneStandalone: StandaloneSignals = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X)',
    platform: 'iPhone',
    maxTouchPoints: 5,
    displayStandalone: true,
    navigatorStandalone: false
  };
  assert.equal(isIosStandalone(iphoneStandalone), true);

  const iphoneBrowser: StandaloneSignals = {
    ...iphoneStandalone,
    displayStandalone: false,
    navigatorStandalone: false
  };
  assert.equal(isIosStandalone(iphoneBrowser), false);

  const androidStandalone: StandaloneSignals = {
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7)',
    platform: 'Linux armv8l',
    maxTouchPoints: 5,
    displayStandalone: true,
    navigatorStandalone: false
  };
  assert.equal(isIosStandalone(androidStandalone), false);
});

test('INV-UI-15: viewportWithoutCover remove diretiva viewport-fit mantendo as demais', () => {
  const raw = 'width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no';
  const cleaned = viewportWithoutCover(raw);
  assert.equal(cleaned, 'width=device-width, initial-scale=1, user-scalable=no');
});

test('INV-UI-15: identifica campos editáveis para ajustar teclado sem folga fixa de 34px', () => {
  const fakeInput = { matches: (sel: string) => sel.includes('input') } as unknown as EventTarget;
  assert.equal(isEditableTarget(fakeInput), true);

  const fakeDiv = { matches: () => false } as unknown as EventTarget;
  assert.equal(isEditableTarget(fakeDiv), false);
});
