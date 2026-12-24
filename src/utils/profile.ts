/**
 * The person's profile (COLAB-2): display name, the 4-digit code the database gives once, and a photo. The rules here
 * match the database's (supabase/migrations/0009_profiles.sql), which is what really enforces them.
 */
export interface Profile {
  userId: string;
  name: string;
  code: string;
  /** One of AVATARS, a JPEG data URL, or null (the generic image, which does not count as a photo). */
  photo: string | null;
}

export const NAME_MAX = 40;
/** The smallest side, in pixels, of a picture a person can send, and the side of what is saved. */
export const MIN_SIDE = 200;
export const OUTPUT_SIDE = 512;
/** The database's limit for the photo's text. */
export const MAX_PHOTO_CHARS = 200_000;

/** The Open Peeps (CC0) drawings that come with the app: public/avatars/ has the files and the licence. */
export const AVATARS: readonly string[] = Array.from({ length: 24 }, (_, i) => `/avatars/open-peeps/peep-${String(i + 1).padStart(2, '0')}.svg`);

export const normalizeName = (name: string): string => name.trim();

/**
 * Characters that show nothing or turn the text around, which would let two names look the same or a name look empty.
 * The same lists are in the database's check (0009_profiles.sql).
 */
const HIDDEN = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]/u;
/** Tag characters are invisible; they only make sense after the black flag (flags of Scotland, Wales…). */
const FLAG_SEQUENCE = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu;
const TAG = /[\u{E0000}-\u{E007F}]/u;
/** The joiner builds emojis and letters of some scripts; next to Latin, Greek, Cyrillic, a space or an end it only hides. */
const LONE_JOINER = /(^|[\u0000-\u08FF\s\u200D])\u200D|\u200D($|[\u0000-\u08FF\s])/u;
/** Something that shows by itself: not a space, a joiner, a combining accent or a variation selector. */
const VISIBLE = /[^\s\u0300-\u036F\u200D\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u;

/** Why this name cannot be saved, or null. Counts characters like the database does (an emoji is one). */
export function nameProblem(name: string): string | null {
  const value = normalizeName(name);
  if (!value) return 'Escreva um nome.';
  if (/\p{Cc}/u.test(value) || HIDDEN.test(value) || TAG.test(value.replace(FLAG_SEQUENCE, '')) || LONE_JOINER.test(value)) {
    return 'O nome tem um caractere que não pode ser usado.';
  }
  if (!VISIBLE.test(value)) return 'Escreva um nome.';
  if (Array.from(value).length > NAME_MAX) return `Use no máximo ${NAME_MAX} caracteres.`;
  return null;
}

export const formatName = (name: string, code: string): string => `${name} #${code}`;

export const isProfileComplete = (profile: Profile | null): boolean =>
  Boolean(profile && normalizeName(profile.name) && profile.photo);

/** Whether the database takes this photo: an avatar of the app, or an embedded JPEG within the limit. */
export function isAllowedPhoto(value: string): boolean {
  if (AVATARS.includes(value)) return true;
  return value.length <= MAX_PHOTO_CHARS && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value);
}

export type ImageKind = 'jpeg' | 'png' | 'webp';

/** The format by the file's first bytes (the name and the declared type can say anything). */
export function imageKind(head: Uint8Array): ImageKind | null {
  const ascii = String.fromCharCode(...head.subarray(0, 12));
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (ascii.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'webp';
  return null;
}

export const FORMAT_PROBLEM = 'Use uma imagem JPEG, PNG ou WebP.';

export function imageProblem(kind: ImageKind | null, width: number, height: number): string | null {
  if (!kind) return FORMAT_PROBLEM;
  if (Math.min(width, height) < MIN_SIDE) {
    return `A imagem precisa ter pelo menos ${MIN_SIDE} pixels de lado (esta tem ${width}×${height}).`;
  }
  return null;
}

export interface Size {
  width: number;
  height: number;
}

/** How far the crop can zoom in while still taking at least MIN_SIDE pixels of the original. */
export const maxZoom = (width: number, height: number): number => Math.max(1, Math.min(width, height) / MIN_SIDE);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The square taken from the original: `zoom` from 1, the offsets from -1 (left, top) to 1 (right, bottom), 0 centred. */
export function cropSquare(size: Size, zoom: number, offsetX: number, offsetY: number): { x: number; y: number; side: number } {
  const side = Math.round(Math.min(size.width, size.height) / clamp(zoom, 1, maxZoom(size.width, size.height)));
  const place = (room: number, offset: number) => Math.round((room / 2) * (1 + clamp(offset, -1, 1)));
  return { x: place(size.width - side, offsetX), y: place(size.height - side, offsetY), side };
}

/** The best quality whose result fits the limit, or null if none does. */
export function compressPhoto(encode: (quality: number) => string): string | null {
  for (const quality of [0.85, 0.75, 0.65, 0.5, 0.35]) {
    const result = encode(quality);
    if (result.length <= MAX_PHOTO_CHARS) return result;
  }
  return null;
}
