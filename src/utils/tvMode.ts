/**
 * Smart TV & low-power performance mode + widescreen viewport detection.
 * Automatically disables heavy backdrop blurs and continuous WebGL/CSS animation loops on Smart TV browsers
 * (e.g., Philco, Tizen, webOS, Android TV) or when the user enables "Modo TV / Desempenho Leve" in Settings.
 */

export type TvModePreference = 'auto' | 'on' | 'off';

export const TV_MODE_KEY = 'aurastream_tv_mode';
export const TV_MODE_EVENT = 'aurastream:tv-mode-change';

export const parseTvModePreference = (value: unknown): TvModePreference =>
  value === 'on' || value === 'off' ? value : 'auto';

const SMART_TV_UA_RE =
  /SmartTV|SMART-TV|Tizen|Web0S|WebOS|NetCast|BRAVIA|Philco|PHILCO|Android\s*TV|AFT[A-Z]|FireTV|Roku|Viera|HbbTV|AppleTV|CrKey|Chromecast|Hisense|TCL|MIBOX|Kodi|Opera\s*TV|Linux\s+(?:arm|aarch64)/i;

export const isSmartTvUserAgent = (userAgent: string): boolean => SMART_TV_UA_RE.test(userAgent);

/** The TV mode is only offered (and a saved choice only obeyed) on a TV browser or on a large landscape window. */
export const isTvModeOffered = ({ userAgent, width, height }: { userAgent: string; width: number; height: number }): boolean =>
  isSmartTvUserAgent(userAgent) || (width >= 900 && height >= 600 && width > height);

export interface LightweightGraphicsInput {
  preference: TvModePreference;
  userAgent: string;
  width: number;
  height: number;
  hoverFine: boolean;
  reducedMotion: boolean;
  deviceMemory?: number;
}

export const shouldUseLightweightGraphics = ({
  preference,
  userAgent,
  width,
  height,
  hoverFine,
  reducedMotion,
  deviceMemory
}: LightweightGraphicsInput): boolean => {
  // A choice saved where the option is not shown (an old "on" on a phone) is ignored: it goes as automatic
  const choice = isTvModeOffered({ userAgent, width, height }) ? preference : 'auto';
  if (choice === 'on') return true;
  if (choice === 'off') return false;
  if (isSmartTvUserAgent(userAgent)) return true;
  if (reducedMotion) return true;
  const isLargeLandscape = width >= 900 && width > height;
  if (isLargeLandscape && (!hoverFine || (deviceMemory !== undefined && deviceMemory <= 2))) {
    return true;
  }
  return false;
};

export function readTvModePreference(): TvModePreference {
  try {
    return parseTvModePreference(localStorage.getItem(TV_MODE_KEY));
  } catch {
    return 'auto';
  }
}

export function evaluateTvMode(preference: TvModePreference = readTvModePreference()): boolean {
  if (typeof window === 'undefined') return preference === 'on';
  const hoverFine = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? true;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const nav = window.navigator as Navigator & { deviceMemory?: number };
  return shouldUseLightweightGraphics({
    preference,
    userAgent: nav.userAgent ?? '',
    width: window.innerWidth,
    height: window.innerHeight,
    hoverFine,
    reducedMotion,
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined
  });
}

export function isTvModeOfferedHere(): boolean {
  if (typeof window === 'undefined') return false;
  return isTvModeOffered({ userAgent: window.navigator.userAgent ?? '', width: window.innerWidth, height: window.innerHeight });
}

export function applyTvMode(active: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('tv-perf', active);
  document.documentElement.dataset.tvMode = active ? 'on' : 'off';
}

export function isTvModeActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('tv-perf');
}

export function saveTvModePreference(preference: TvModePreference): void {
  try {
    localStorage.setItem(TV_MODE_KEY, preference);
  } catch {
    /* private mode */
  }
  const active = evaluateTvMode(preference);
  applyTvMode(active);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TV_MODE_EVENT, { detail: { preference, active } }));
  }
}

export function isWidescreenViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth >= 900 && window.innerWidth > window.innerHeight;
}

export function isLandscapePlayerViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth >= 640 && window.innerWidth > window.innerHeight;
}

export function startTvMode(): () => void {
  const sync = () => {
    const active = evaluateTvMode(readTvModePreference());
    applyTvMode(active);
  };
  sync();
  if (typeof window === 'undefined') return () => undefined;

  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  window.addEventListener('resize', sync, { passive: true });
  motionQuery?.addEventListener?.('change', sync);
  return () => {
    window.removeEventListener('resize', sync);
    motionQuery?.removeEventListener?.('change', sync);
  };
}
