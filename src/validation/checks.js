/** Small yes/no checks and patterns shared by the validators. */

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
export const PHONE_PATTERN = /^\d{10}$/;
export const PINCODE_PATTERN = /^\d{6}$/;

/** Letters, digits, spaces and hyphens, starting with a letter or digit. */
export const SPEC_NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u;

/** bcrypt only reads the first 72 bytes of a password. */
export const MAX_PASSWORD_BYTES = 72;

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isBlank(value) {
  return (
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
  );
}

/** At least 8 characters with a letter and a digit. */
export function isAcceptablePassword(value) {
  return value.length >= 8 && /\p{L}/u.test(value) && /\d/.test(value);
}

/** "42" -> 42. Anything that is not a plain whole number gives NaN. */
export function parseWholeNumber(text) {
  return /^-?\d+$/.test(text) ? Number(text) : Number.NaN;
}

/** "fullName" -> "Full name". Used when a validator gives no label of its own. */
export function labelFor(key) {
  const words = key.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "Oak Planter Stand" -> "oak-planter-stand", and "Café" -> "cafe". */
export function slugify(text) {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Makes user text safe to put inside a regular expression. */
export function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
