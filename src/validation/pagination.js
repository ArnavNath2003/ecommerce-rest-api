export const DEFAULT_PAGE_SIZE = 12;
export const MAX_PAGE_SIZE = 50;
const MAX_PAGE = 100000;

/** Reads ?page and ?limit: page starts at 1, limit is 1 to 50 and 12 when left out. */
export function readPagination(reader) {
  return {
    page: reader.integer('page', { optional: true, min: 1, max: MAX_PAGE }) ?? 1,
    limit:
      reader.integer('limit', { optional: true, min: 1, max: MAX_PAGE_SIZE }) ?? DEFAULT_PAGE_SIZE,
  };
}
