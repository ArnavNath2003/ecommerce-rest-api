/** True for the 24 hex characters of a MongoDB ObjectId, the form of user and order ids. */
export function isObjectId(value) {
  return /^[0-9a-f]{24}$/i.test(value);
}
