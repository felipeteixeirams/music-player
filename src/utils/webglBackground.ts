import { isSmartTvUserAgent } from './tvMode';

/**
 * Whether the login screen may draw its animated WebGL glow. Not on Android or Smart TVs: low-end GPUs
 * choke on layered WebGL + blur compositors, so they get the static CSS glow, which looks the same, only still.
 */
export const allowsWebGlBackground = (userAgent: string): boolean =>
  !/Android/i.test(userAgent) && !isSmartTvUserAgent(userAgent);
