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

/*
 * TV-6: the cursor where there is a side menu. `<html data-cursor="keys">` says the remote or the keyboard is in use
 * (index.css draws the cursor only then); a tap or a click takes it away, so touch and mouse look as before.
 */
const SIDE_MENU = '[data-side-menu]';
/** A bar fixed over the content (the mini player of the wide screen). */
const FIXED_BAR = '[data-tv-bar]';

const setCursorKeys = (on: boolean) => {
  if (on) document.documentElement.dataset.cursor = 'keys';
  else delete document.documentElement.dataset.cursor;
};

const sideMenu = (): HTMLElement | undefined => {
  const menu = document.querySelector<HTMLElement>(SIDE_MENU);
  return menu && isVisibleElement(menu) ? menu : undefined;
};

const currentMenuItem = () => sideMenu()?.querySelector<HTMLElement>('[aria-current="page"]') ?? undefined;

/** Puts the cursor on the menu item of the screen shown. With `onlyIfIdle`, never takes the focus from something else. */
export function focusCurrentMenuItem({ onlyIfIdle = false } = {}): void {
  if (onlyIfIdle && ((document.activeElement && document.activeElement !== document.body) || openOverlays().length > 0)) return;
  currentMenuItem()?.focus({ preventScroll: true });
}

export const isCursorInUse = (): boolean => document.documentElement.dataset.cursor === 'keys';

/** Whole on screen and not under the bar fixed over the content. */
function isShown(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  const bar = el.closest(FIXED_BAR) ? undefined : document.querySelector(FIXED_BAR)?.getBoundingClientRect();
  return (
    rect.top >= -1 && rect.left >= -1 && rect.right <= window.innerWidth + 1 &&
    rect.bottom <= (bar && bar.height > 0 ? bar.top : window.innerHeight) + 1
  );
}

/**
 * Keeps the cursor of the content (INV-TV-08) when the page changes under it, with no key pressed: a row drawn anew
 * takes the focus to the body, and something coming in above (or the mini player below) takes the item off the screen.
 * Another page is left to the levels, and a cursor the arrows scrolled away from stays where the reading is.
 */
function installCursorKeeper(): () => void {
  let kept: { el: HTMLElement; page: string; key: string; section: string; index: number; shown: boolean; covered?: boolean } | null = null;

  // No layout is read for these: they run at every move of the focus
  const pageNow = () =>
    `${document.querySelector(`${SIDE_MENU} [aria-current="page"]`)?.textContent}|${document.querySelector('main')?.getAttribute('data-tv-levels')}`;
  // A song card has no name of its own (its text is the duration): the title beside it tells it apart
  const keyOf = (el: HTMLElement) => (el.hasAttribute('aria-label') ? labelOf(el) : `${labelOf(el)}|${el.parentElement?.textContent}`);
  const sectionOf = (el: HTMLElement) => el.closest('section[aria-label]')?.getAttribute('aria-label') ?? '';
  const inSection = (main: ParentNode, section: string) =>
    Array.from(main.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => sectionOf(el) === section);

  const onFocus = (event: FocusEvent) => {
    const el = event.target;
    const main = el instanceof HTMLElement ? el.closest('main') : null;
    if (!(el instanceof HTMLElement) || !main) {
      kept = null;
      return;
    }
    // A dialog, sheet or menu drawn inside the content stands in for nothing: the item that opened it stays the one kept
    if (el.closest(OVERLAY_SELECTOR)) {
      if (kept) kept.covered = true;
      return;
    }
    const section = sectionOf(el);
    // Every focus by key is followed by a scroll to the item
    kept = { el, page: pageNow(), key: keyOf(el), section, index: inSection(main, section).indexOf(el), shown: true };
  };

  const onScroll = () => {
    if (kept && kept.el === document.activeElement) kept.shown = isShown(kept.el);
  };

  const onMutation = () => {
    if (!kept || !isCursorInUse() || !sideMenu()) return;
    const active = document.activeElement;
    if (active === kept.el) {
      if (kept.shown && !isShown(kept.el)) kept.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
      return;
    }
    const main = document.querySelector('main');
    if ((active && active !== document.body) || !main || pageNow() !== kept.page || openOverlays().length > 0) return;
    const { el, key, section, index } = kept;
    let again: HTMLElement | undefined = el.isConnected && isVisibleElement(el) ? el : undefined;
    if (!again) {
      const near = inSection(main, section).filter(isVisibleElement);
      again =
        near.find((item) => keyOf(item) === key) ??
        near[Math.min(index, near.length - 1)] ??
        focusableIn(main).find((item) => !isEditableElement(item));
    }
    // Nothing yet (a spinner): the next change tries again
    if (!again) return;
    // Back from what covered the page: the page stays where it was
    if (kept.covered && again === el) again.focus({ preventScroll: true });
    else focusElement(again);
  };

  document.addEventListener('focusin', onFocus);
  window.addEventListener('scroll', onScroll, true);
  const observer = new MutationObserver(onMutation);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener('focusin', onFocus);
    window.removeEventListener('scroll', onScroll, true);
    observer.disconnect();
  };
}

/** Where "right" from the menu goes: the last item of the content that had the cursor, or the first one on screen. */
function enterContent(candidates: HTMLElement[], last: HTMLElement | undefined): HTMLElement | undefined {
  if (last && candidates.includes(last)) return last;
  const usable = candidates.filter((el) => !isEditableElement(el));
  const inMain = usable.filter((el) => el.closest('main'));
  const onScreen = inMain.find((el) => {
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= window.innerHeight && rect.right <= window.innerWidth;
  });
  return onScreen ?? inMain[0] ?? usable[0];
}

/** The next item with a side menu on screen: the menu is a column of its own, left only from the first column. */
function moveWithSideMenu(
  menu: HTMLElement,
  current: HTMLElement,
  candidates: HTMLElement[],
  direction: SpatialDirection,
  lastContent: HTMLElement | undefined
): HTMLElement | undefined {
  const content = candidates.filter((el) => el !== current && !menu.contains(el));
  if (menu.contains(current)) {
    if (direction === 'right') return enterContent(content, lastContent);
    if (direction === 'left') return undefined;
    const items = candidates.filter((el) => menu.contains(el));
    return items[items.indexOf(current) + (direction === 'down' ? 1 : -1)];
  }

  const bar = current.closest(FIXED_BAR);
  const from = current.getBoundingClientRect();
  const nearest = (pool: HTMLElement[]) =>
    pool[findSpatialCandidate(from, pool.map((el) => el.getBoundingClientRect()), direction)];

  if (direction === 'left' || direction === 'right') {
    let row = content.filter((el) => el.closest(FIXED_BAR) === bar);
    if (direction === 'left') {
      // Only what is on the same row: otherwise a row as wide as the screen would send "left" to another line
      row = row.filter((el) => {
        const rect = el.getBoundingClientRect();
        return overlapLength(from.top, from.bottom, rect.top, rect.bottom) > 0;
      });
      return nearest(row) ?? currentMenuItem();
    }
    return nearest(row);
  }
  // Scrolled past the item (reading what has nothing to focus): the arrow first brings it back
  if (!bar && (direction === 'up' ? from.bottom <= 0 : from.top >= window.innerHeight)) return undefined;
  // The bar over the content is reached only when the content has nothing further, to focus or to read
  const target =
    nearest(content.filter((el) => !el.closest(FIXED_BAR))) ??
    (!bar && current.closest('main, header') && scrollLeft(direction) >= 1 ? undefined : nearest(content));
  // Coming from outside, the song itself (card or row), not a small button inside it; from such a button, its column
  const outer = target?.parentElement?.closest<HTMLElement>('[role="button"]');
  return outer && content.includes(outer) && !current.parentElement?.closest('[role="button"]') ? outer : target;
}

/** How much of the page is still to be seen that way. */
const scrollLeft = (direction: SpatialDirection): number =>
  direction === 'up' ? window.scrollY : document.documentElement.scrollHeight - window.innerHeight - window.scrollY;

/**
 * Nothing further up or down to focus: scrolls the page so it can be read to its end. The item with the cursor may
 * leave the screen; the arrows bring it back, and "left" goes to the menu.
 */
function scrollAround(current: HTMLElement, direction: SpatialDirection): void {
  if ((direction !== 'up' && direction !== 'down') || !current.closest('main, header')) return;
  const step = Math.min(120, Math.max(0, scrollLeft(direction)));
  window.scrollBy({ top: direction === 'down' ? step : -step, behavior: 'auto' });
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
  // The last item of the content that had the cursor: "right" from the side menu goes back to it
  let lastContent: HTMLElement | undefined;
  const onFocusIn = (event: FocusEvent) => {
    if (event.target instanceof HTMLElement && event.target.closest('main')) lastContent = event.target;
  };
  const onCursorKey = (event: KeyboardEvent) => {
    if ((directionFromKey(event.key, event.keyCode) || event.key === 'Tab') && !isEditableElement(document.activeElement)) setCursorKeys(true);
  };
  const onPointerDown = () => setCursorKeys(false);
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

    // The body is not an item: measured from it (the middle of the whole page), an arrow would jump far down
    const currentEl =
      active instanceof HTMLElement && active !== document.body && scope.contains(active) && isVisibleElement(active) ? active : null;
    const menu = scope === document.body ? sideMenu() : undefined;

    if (!currentEl) {
      event.preventDefault();
      const preferred =
        (menu && currentMenuItem()) ??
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

    let target: HTMLElement | undefined;
    if (menu) {
      // With a side menu the arrows never scroll the page on their own: the cursor would leave the screen
      event.preventDefault();
      target = moveWithSideMenu(menu, currentEl, candidates, direction, lastContent);
      if (!target) scrollAround(currentEl, direction);
    } else {
      const filtered = candidates.filter((el) => el !== currentEl);
      const currentRect = currentEl.getBoundingClientRect();
      const candidateRects = filtered.map((el) => el.getBoundingClientRect());
      target = filtered[findSpatialCandidate(currentRect, candidateRects, direction)];
      if (target) event.preventDefault();
    }

    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: isTvModeActive() ? 'auto' : 'smooth'
      });
    }
  };

  window.addEventListener('keydown', onCursorKey, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('focusin', onFocusIn);
  window.addEventListener('keydown', onKeyDown);
  const tv = isRemoteDevice();
  if (tv) setCursorKeys(true);
  // After the levels, which place the cursor of a page that opens or closes
  const removeLevelFocus = tv ? installLevelFocus() : undefined;
  const removeCursorKeeper = installCursorKeeper();
  // Tells the Android shell that the page handles "back" on its own, one level at a time (NavigationPolicy.BACK_SCRIPT)
  if (tv) document.documentElement.dataset.tvBack = 'page';
  return () => {
    window.removeEventListener('keydown', onCursorKey, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('focusin', onFocusIn);
    window.removeEventListener('keydown', onKeyDown);
    removeLevelFocus?.();
    removeCursorKeeper();
    setCursorKeys(false);
    delete document.documentElement.dataset.tvBack;
  };
}
