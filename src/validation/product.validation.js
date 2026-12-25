import { artColorSlots, artKinds, categorySlugs } from '../config/store.js';
import { PRODUCT_SORTS } from '../services/product.service.js';
import { validationError } from '../utils/ApiError.js';
import { HEX_COLOR_PATTERN, SLUG_PATTERN, isBlank, slugify } from './checks.js';
import { readPagination } from './pagination.js';
import { readBody, readQuery } from './reader.js';

const MAX_PRICE = 1000000;
const MAX_STOCK = 100000;
const SLUG_HINT =
  'Slug can use lower-case letters, digits and single hyphens, such as oak-planter-stand';

/** GET /api/products */
export function validateProductQuery(query) {
  const reader = readQuery(query);
  const filters = {
    search: reader.string('search', { optional: true, max: 80 }),
    category: reader.oneOf('category', categorySlugs, { optional: true }),
    minPrice: reader.integer('minPrice', { optional: true, label: 'Minimum price' }),
    maxPrice: reader.integer('maxPrice', { optional: true, label: 'Maximum price' }),
    inStock: reader.flag('inStock', { optional: true }),
    sort: reader.oneOf('sort', Object.keys(PRODUCT_SORTS), { optional: true }),
    ...readPagination(reader),
  };
  if (filters.minPrice > filters.maxPrice) {
    reader.fail('minPrice', 'Minimum price cannot be higher than the maximum price');
  }
  reader.assertValid();
  return filters;
}

/** The picture: a known drawing and one hex color for each of its slots. */
function readArt(reader, optional) {
  const art = reader.object('art', { optional });
  if (!art) return undefined;

  const kind = art.oneOf('kind', artKinds);
  const colors = art.object('colors');
  return {
    kind,
    colors:
      colors &&
      Object.fromEntries(
        artColorSlots.map((slot) => [
          slot,
          colors.string(slot, {
            label: `Color "${slot}"`,
            pattern: HEX_COLOR_PATTERN,
            hint: `Color "${slot}" must be a hex value such as #1F4D3A`,
          }),
        ]),
      ),
  };
}

/**
 * Reads the product fields a manager may set. id, rating, ratingCount and createdAt
 * belong to the server and are never read. With `partial`, a field that was not
 * sent is skipped, and a field that was sent must be valid.
 */
function readProductFields(reader, { partial }) {
  const optionalUnlessSent = (key, optionalOnCreate = false) =>
    partial ? !reader.has(key) : optionalOnCreate;

  const fields = {
    slug: reader.string('slug', {
      optional: optionalUnlessSent('slug', true),
      max: 80,
      pattern: SLUG_PATTERN,
      hint: SLUG_HINT,
    }),
    name: reader.string('name', { optional: optionalUnlessSent('name'), min: 2, max: 80 }),
    category: reader.oneOf('category', categorySlugs, { optional: optionalUnlessSent('category') }),
    price: reader.integer('price', {
      optional: optionalUnlessSent('price'),
      min: 1,
      max: MAX_PRICE,
    }),
    compareAtPrice: reader.integer('compareAtPrice', {
      label: 'Compare-at price',
      optional: true,
      nullable: true,
      min: 1,
      max: MAX_PRICE,
    }),
    badge: reader.string('badge', { optional: true, nullable: true, max: 20 }),
    stock: reader.integer('stock', {
      optional: optionalUnlessSent('stock'),
      min: 0,
      max: MAX_STOCK,
    }),
    shortDescription: reader.string('shortDescription', {
      optional: optionalUnlessSent('shortDescription'),
      max: 140,
    }),
    description: reader.string('description', {
      optional: optionalUnlessSent('description'),
      max: 2000,
    }),
    features: reader.stringList('features', {
      optional: optionalUnlessSent('features', true),
      maxItems: 8,
      maxLength: 120,
    }),
    specs: reader.stringMap('specs', { optional: optionalUnlessSent('specs', true) }),
    tags: reader.stringList('tags', {
      optional: optionalUnlessSent('tags', true),
      maxItems: 10,
      maxLength: 30,
    }),
    art: readArt(reader, optionalUnlessSent('art')),
  };

  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

/** POST /api/admin/products. Without a slug, one is made from the name. */
export function validateNewProduct(body) {
  const reader = readBody(body);
  const fields = readProductFields(reader, { partial: false });

  if (isBlank(body.slug) && fields.name !== undefined) {
    fields.slug = slugify(fields.name);
    if (fields.slug === '') {
      reader.fail('slug', 'Slug is required because the name has no letters or digits');
    }
  }

  reader.assertValid();
  return fields;
}

/** PUT /api/admin/products/:id. Only the fields that were sent are returned. */
export function validateProductChanges(body) {
  const reader = readBody(body);
  const changes = readProductFields(reader, { partial: true });
  reader.assertValid();

  if (Object.keys(changes).length === 0) {
    throw validationError([], 'Send at least one product field to change');
  }
  return changes;
}
