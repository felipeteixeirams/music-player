import { isTvModeActive } from './tvMode';

export type SpatialDirection = 'up' | 'down' | 'left' | 'right';

export interface SpatialRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

const centerOf = (rect: SpatialRect) => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2
});

const overlapLength = (aStart: number, aEnd: number, bStart: number, bEnd: number): number =>
  Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));

/**
 * Picks the best candidate element in `direction` from `current`.
 * Balances primary-axis distance with perpendicular alignment so D-pad movement feels predictable in rows and grids.
 */
export function findSpatialCandidate(
  current: SpatialRect,
  candidates: SpatialRect[],
  direction: SpatialDirection
): number {
  const cur = centerOf(current);
  let bestIdx = -1;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    if (cand.width <= 0 || cand.height <= 0) continue;
    const c = centerOf(cand);
    const dx = c.x - cur.x;
    const dy = c.y - cur.y;

    let primary = 0;
    let perp = 0;
    let hasAxisOverlap = false;

    if (direction === 'right') {
      if (dx <= 2) continue;
      primary = dx;
      perp = Math.abs(dy);
      hasAxisOverlap = overlapLength(current.top, current.bottom, cand.top, cand.bottom) > 0;
    } else if (direction === 'left') {
      if (dx >= -2) continue;
      primary = -dx;
      perp = Math.abs(dy);
      hasAxisOverlap = overlapLength(current.top, current.bottom, cand.top, cand.bottom) > 0;
    } else if (direction === 'down') {
      if (dy <= 2) continue;
      primary = dy;
      perp = Math.abs(dx);
      hasAxisOverlap = overlapLength(current.left, current.right, cand.left, cand.right) > 0;
    } else {
      if (dy >= -2) continue;
      primary = -dy;
      perp = Math.abs(dx);
      hasAxisOverlap = overlapLength(current.left, current.right, cand.left, cand.right) > 0;
    }

    // Strongly prefer items that align with the current row/column
    const perpWeight = hasAxisOverlap ? 0.65 : 2.3;
    const score = primary + perp * perpWeight;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[role="button"]:not([aria-disabled="true"])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex="0"]'
].join(',');

function isVisibleElement(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden') || el.closest('[hidden], [aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getActiveScope(): HTMLElement {
  const overlays = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [data-expanded-player="true"]')
  ).filter(isVisibleElement);
  if (overlays.length > 0) return overlays[overlays.length - 1];
  return document.body;
}

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return type !== 'button' && type !== 'submit' && type !== 'reset' && type !== 'checkbox' && type !== 'radio' && type !== 'range';
  }
  return false;
}

function directionFromKey(key: string, keyCode?: number): SpatialDirection | null {
  if (key === 'ArrowUp' || key === 'Up' || keyCode === 38) return 'up';
  if (key === 'ArrowDown' || key === 'Down' || keyCode === 40) return 'down';
  if (key === 'ArrowLeft' || key === 'Left' || keyCode === 37) return 'left';
  if (key === 'ArrowRight' || key === 'Right' || keyCode === 39) return 'right';
  return null;
}

export interface RemoteNavigationHandlers {
  onBack?: () => boolean;
  onTogglePlayPause?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
}

/**
 * Installs keyboard / Smart TV remote control navigation (D-pad arrows, Back/Escape, media keys).
 * Uses bubble phase so components that handle specific arrow keys (e.g. queue reordering) take precedence.
 */
export function installRemoteNavigation(handlers: RemoteNavigationHandlers): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

    const active = document.activeElement;
    const editable = isEditableElement(active);

    // Hardware media keys on TV remotes
    if (event.key === 'MediaPlayPause' || event.key === 'MediaPlay' || event.key === 'MediaPause') {
      event.preventDefault();
      handlers.onTogglePlayPause?.();
      return;
    }
    if (event.key === 'MediaTrackNext') {
      event.preventDefault();
      handlers.onNext?.();
      return;
    }
    if (event.key === 'MediaTrackPrevious') {
      event.preventDefault();
      handlers.onPrevious?.();
      return;
    }

    // Back keys on Smart TV remotes (Escape, GoBack, XF86Back, WebOS 461, Tizen 10009, or Backspace outside inputs)
    const isBackKey =
      event.key === 'Escape' ||
      event.key === 'GoBack' ||
      event.key === 'BrowserBack' ||
      event.key === 'XF86Back' ||
      event.keyCode === 461 ||
      event.keyCode === 10009 ||
      (!editable && event.key === 'Backspace');

    if (isBackKey) {
      if (handlers.onBack?.()) {
        event.preventDefault();
      }
      return;
    }

    const direction = directionFromKey(event.key, event.keyCode);
    if (!direction) return;

    // Allow text navigation inside editable inputs on Left/Right, and allow range slider scrubbing on Left/Right
    if (editable && (direction === 'left' || direction === 'right')) return;
    if (active instanceof HTMLInputElement && active.type === 'range' && (direction === 'left' || direction === 'right')) {
      return;
    }

    const scope = getActiveScope();
    const candidates = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisibleElement);
    if (candidates.length === 0) return;

    const currentEl = active instanceof HTMLElement && scope.contains(active) && isVisibleElement(active) ? active : null;

    if (!currentEl) {
      event.preventDefault();
      const preferred =
        candidates.find((el) => el.getAttribute('aria-current') === 'page') ??
        candidates[0];
      preferred.focus({ preventScroll: true });
      preferred.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: isTvModeActive() ? 'auto' : 'smooth'
      });
      return;
    }

    const filtered = candidates.filter((el) => el !== currentEl);
    const currentRect = currentEl.getBoundingClientRect();
    const candidateRects = filtered.map((el) => el.getBoundingClientRect());
    const matchIdx = findSpatialCandidate(currentRect, candidateRects, direction);

    if (matchIdx >= 0) {
      event.preventDefault();
      const target = filtered[matchIdx];
      target.focus({ preventScroll: true });
      target.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: isTvModeActive() ? 'auto' : 'smooth'
      });
    }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
