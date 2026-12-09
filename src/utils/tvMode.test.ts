import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSmartTvUserAgent, shouldUseLightweightGraphics } from './tvMode';
import { findSpatialCandidate, type SpatialRect } from './tvRemote';

test('isSmartTvUserAgent identifies Smart TVs including Philco and excludes desktop/iPhone', () => {
  const philco = 'Mozilla/5.0 (Linux; armv7l; Philco SmartTV) AppleWebKit/537.36 Opera/12.0';
  const tizen = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36';
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15';
  const macbook = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0';

  assert.equal(isSmartTvUserAgent(philco), true);
  assert.equal(isSmartTvUserAgent(tizen), true);
  assert.equal(isSmartTvUserAgent(iphone), false);
  assert.equal(isSmartTvUserAgent(macbook), false);
});

test('shouldUseLightweightGraphics honors manual override and detects TV/low-power landscape', () => {
  const desktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';

  assert.equal(
    shouldUseLightweightGraphics({
      preference: 'on',
      userAgent: desktop,
      width: 1440,
      height: 900,
      hoverFine: true,
      reducedMotion: false
    }),
    true
  );

  assert.equal(
    shouldUseLightweightGraphics({
      preference: 'off',
      userAgent: 'Mozilla/5.0 (SMART-TV; Tizen)',
      width: 1920,
      height: 1080,
      hoverFine: false,
      reducedMotion: true
    }),
    false
  );

  // Desktop laptop keeps full effects in auto
  assert.equal(
    shouldUseLightweightGraphics({
      preference: 'auto',
      userAgent: desktop,
      width: 1440,
      height: 900,
      hoverFine: true,
      reducedMotion: false,
      deviceMemory: 8
    }),
    false
  );

  // Generic widescreen TV browser with coarse/no pointer hover enables lightweight graphics automatically
  assert.equal(
    shouldUseLightweightGraphics({
      preference: 'auto',
      userAgent: desktop,
      width: 1280,
      height: 720,
      hoverFine: false,
      reducedMotion: false
    }),
    true
  );
});

test('findSpatialCandidate navigates accurately across a 2D remote grid', () => {
  const rect = (left: number, top: number, width = 100, height = 50): SpatialRect => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height
  });

  const current = rect(100, 100);
  const candidates = [
    rect(250, 100), // 0: right in same row
    rect(250, 220), // 1: diagonal down-right
    rect(100, 200), // 2: directly below
    rect(100, 20)   // 3: directly above
  ];

  assert.equal(findSpatialCandidate(current, candidates, 'right'), 0);
  assert.equal(findSpatialCandidate(current, candidates, 'down'), 2);
  assert.equal(findSpatialCandidate(current, candidates, 'up'), 3);
  assert.equal(findSpatialCandidate(current, candidates, 'left'), -1);
});
