import { isSmartTvUserAgent, isTvModeActive } from './tvMode';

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

/**
 * A TV (browser or the Android TV shell, which says so in its user agent). Everything about levels and focus below is
 * only for it: phones, touch and mouse keep their behavior.
 */
export function isRemoteDevice(): boolean {
  return typeof navigator !== 'undefined' && isSmartTvUserAgent(navigator.userAgent ?? '');
}

const OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [data-expanded-player="true"]';

/** Stacking level of an element: the highest z-index among it and its ancestors. */
function layerOf(el: HTMLElement): number {
  let layer = 0;
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const z = parseInt(window.getComputedStyle(node).zIndex, 10);
    if (z > layer) layer = z;
  }
  return layer;
}

/** The open menus, sheets and dialogs, the one on top last (equal levels keep the order of the page). */
function openOverlays(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR))
    .filter(isVisibleElement)
    .map((el) => ({ el, layer: layerOf(el) }))
    .sort((a, b) => a.layer - b.layer)
    .map((entry) => entry.el);
}

/**
 * Closes the level on top the way a finger would: its way back (`data-tv-back`), its "close"/"cancel" button or its
 * backdrop, never another button (nothing is deleted or sent). True when something was open, even if it did not close:
 * "back" never leaves the app over it.
 */
function closeTopLevel(): boolean {
  const top = openOverlays().pop();
  if (!top) {
    // A page inside the screen with its own way back (a podcast category)
    const inPage = Array.from(document.querySelectorAll<HTMLElement>('main [data-tv-back]')).filter(isVisibleElement).pop();
    inPage?.click();
    return Boolean(inPage);
  }
  const buttons = Array.from(top.querySelectorAll<HTMLButtonElement>('button')).filter((b) => !b.disabled && isVisibleElement(b));
  const close =
    buttons.find((b) => b.hasAttribute('data-tv-back')) ??
    buttons.find((b) => /^Fechar( |$)/.test(b.getAttribute('aria-label') ?? '')) ??
    buttons.find((b) => /^(Cancelar|Fechar|Pronto)$/.test(b.textContent?.trim() ?? ''));
  if (close) {
    close.click();
    return true;
  }
  // A menu's backdrop is the element before it; a sheet is its own backdrop or sits inside it
  const backdrop =
    top.getAttribute('role') === 'menu'
      ? (top.previousElementSibling as HTMLElement | null)
      : window.getComputedStyle(top).position === 'fixed'
        ? top
        : top.parentElement;
  if (backdrop && window.getComputedStyle(backdrop).position === 'fixed') backdrop.click();
  return true;
}

function getActiveScope(): HTMLElement {
  if (isRemoteDevice()) return openOverlays().pop() ?? document.body;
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

function focusElement(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
}

const focusableIn = (scope: ParentNode): HTMLElement[] =>
  Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisibleElement);

/** The first item of a level. Text fields are left out: focusing one opens the TV's keyboard. */
function focusFirstIn(scope: ParentNode): HTMLElement | undefined {
  const first = focusableIn(scope).find((el) => !isEditableElement(el));
  if (first) focusElement(first);
  return first;
}

const labelOf = (el: HTMLElement) => `${el.tagName}|${el.getAttribute('aria-label') ?? el.textContent}`;

// No layout is read here: this runs at every move of the focus, on TVs with little to spare
const sameLabel = (scope: ParentNode, label: string) =>
  Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => labelOf(el) === label);

/** How to find an item again after its screen was drawn anew. */
function describe(el: HTMLElement) {
  const label = labelOf(el);
  return { el, label, index: sameLabel(el.closest(OVERLAY_SELECTOR) ?? document.body, label).indexOf(el) };
}
type Opener = ReturnType<typeof describe>;

function findAgain(opener: Opener, scope: ParentNode): HTMLElement | undefined {
  if (opener.el.isConnected && isVisibleElement(opener.el) && scope.contains(opener.el)) return opener.el;
  const same = sameLabel(scope, opener.label);
  const again = same[opener.index];
  return again && isVisibleElement(again) ? again : same.find(isVisibleElement);
}

/**
 * The open levels of the screen, outermost first: the pages listed in `data-tv-levels` (JSON, on `main` or on an
 * overlay) and the overlays themselves.
 */
function openLevels(): (HTMLElement | string)[] {
  const pages = (el: Element): string[] => {
    const list = el.getAttribute('data-tv-levels');
    return list ? (JSON.parse(list) as string[]) : [];
  };
  const overlays = openOverlays();
  const inPage = Array.from(document.querySelectorAll('[data-tv-levels]')).filter((el) => !el.matches(OVERLAY_SELECTOR));
  return [...inPage.flatMap(pages), ...overlays.flatMap((el) => [el, ...pages(el)])];
}

/**
 * On a TV, takes the focus into what the remote opens and gives it back to the item that opened it when it closes.
 * Nothing moves after a tap or a click: only after a key of the remote.
 */
function installLevelFocus(): () => void {
  let fromRemote = false;
  // The last items that had the focus: a new level may have taken it before it is seen here
  let recent: Opener[] = [];
  let stack: { level: HTMLElement | string; opener?: Opener }[] = openLevels().map((level) => ({ level }));

  // What the last change of level asks of the focus, until the next key or tap: the screen of a level may be drawn
  // (a spinner, then its content) well after the level is known
  let wanted: { back: boolean; opener?: Opener } | null = null;
  // Where the focus waits while the content is not there; never the side bar, which is not part of the page
  let standIn: HTMLElement | undefined;

  const onKey = () => {
    fromRemote = true;
    wanted = null;
  };
  const onPointer = () => {
    fromRemote = false;
    wanted = null;
  };
  const onFocus = (event: FocusEvent) => {
    if (event.target instanceof HTMLElement) recent = [...recent.slice(-7), describe(event.target)];
  };

  /** The content of the page, or while it has none the way back above it. */
  const focusPage = (lost: boolean) => {
    const main = document.querySelector('main');
    const header = document.querySelector('header');
    const content = main ? focusFirstIn(main) : undefined;
    if (content) standIn = undefined;
    else if (lost && header) standIn = focusFirstIn(header);
  };

  const sync = () => {
    const levels = openLevels();
    const added = levels.filter((level) => !stack.some((entry) => entry.level === level));
    const removed = stack.filter((entry) => !levels.includes(entry.level));
    const overlay = openOverlays().pop();
    const inside = (el: HTMLElement) =>
      added.some((level) => level instanceof HTMLElement && level.contains(el));
    // What opened the new level: the last item focused outside it, or what had opened the one it replaces
    const opener =
      added.length > 0
        ? removed[0]?.opener ?? [...recent].reverse().find((item) => !inside(item.el))
        : undefined;
    stack = levels.map((level) => stack.find((entry) => entry.level === level) ?? { level, opener });
    if (!fromRemote) return;
    if (added.length > 0 || removed.length > 0) {
      wanted = { back: added.length === 0, opener: added.length === 0 ? removed[0].opener : undefined };
      standIn = undefined;
    }

    const active = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    const lost = !active || !active.isConnected || !isVisibleElement(active);
    const waiting = lost || active === standIn;
    const scope = overlay ?? document.body;

    // Back: to what opened the level, as soon as it is on screen again (the way back above the page is not it)
    const away = waiting || !scope.contains(active) || Boolean(active?.closest('header') && !isEditableElement(active));
    if (wanted?.back && away) {
      const back = wanted.opener && findAgain(wanted.opener, scope);
      if (back && !isEditableElement(back)) {
        if (back !== active) focusElement(back);
        standIn = undefined;
      } else if (lost || !scope.contains(active)) {
        if (overlay) focusFirstIn(overlay);
        else {
          focusPage(true);
          // The opener may still come with the content: keep looking for it
          standIn = document.activeElement as HTMLElement;
        }
      }
    } else if (overlay) {
      if (lost || !overlay.contains(active)) focusFirstIn(overlay);
    } else if (wanted && !wanted.back && waiting) {
      focusPage(lost);
    }
  };

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onPointer, true);
  document.addEventListener('focusin', onFocus);
  const observer = new MutationObserver(sync);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-tv-levels', 'data-expanded-player', 'hidden']
  });
  return () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('focusin', onFocus);
    observer.disconnect();
  };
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
      // On a TV the level on top closes first; the screen's own handler takes what is left
      if ((isRemoteDevice() && closeTopLevel()) || handlers.onBack?.()) {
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
  const tv = isRemoteDevice();
  const removeLevelFocus = tv ? installLevelFocus() : undefined;
  // Tells the Android shell that the page handles "back" on its own, one level at a time (NavigationPolicy.BACK_SCRIPT)
  if (tv) document.documentElement.dataset.tvBack = 'page';
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    removeLevelFocus?.();
    delete document.documentElement.dataset.tvBack;
  };
}
