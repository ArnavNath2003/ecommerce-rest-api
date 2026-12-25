/**
 * Fetches one page and the total in parallel and returns the list shape every list
 * endpoint uses: { items, page, limit, total, totalPages }. Items are plain objects
 * (lean), ready for a serializer.
 */
export async function findPage(Model, { filter = {}, sort, page, limit }) {
  const [items, total] = await Promise.all([
    Model.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Model.countDocuments(filter),
  ]);

  return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
}

/** Applies a serializer to the items of a page and leaves the counters as they are. */
export function mapPage(page, serialize) {
  return { ...page, items: page.items.map(serialize) };
}
