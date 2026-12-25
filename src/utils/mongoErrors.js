const DUPLICATE_KEY = 11000;

/** True when MongoDB refused a write because a unique index already has that value. */
export function isDuplicateKeyError(error) {
  return error?.code === DUPLICATE_KEY;
}
