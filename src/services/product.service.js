import { categories } from '../config/store.js';
import { CartItem, Product } from '../models/index.js';
import { conflict, notFound, validationError } from '../utils/ApiError.js';
import { isDuplicateKeyError } from '../utils/mongoErrors.js';
import { findPage, mapPage } from '../utils/pagination.js';
import { toProduct } from '../utils/serializers.js';

/** The values of ?sort= and the MongoDB order each one stands for. */
export const PRODUCT_SORTS = {
  newest: { createdAt: -1 },
  'price-asc': { price: 1 },
  'price-desc': { price: -1 },
  rating: { rating: -1, ratingCount: -1 },
  popular: { ratingCount: -1 },
};

function buildFilter({ search, category, minPrice, maxPrice, inStock }) {
  const filter = {};
  if (search) filter.$text = { $search: search };
  if (category) filter.category = category;
  if (minPrice !== undefined) filter.price = { $gte: minPrice };
  if (maxPrice !== undefined) filter.price = { ...filter.price, $lte: maxPrice };
  if (inStock) filter.stock = { $gt: 0 };
  return filter;
}

/** Every order ends with _id, so equal values never shuffle between two pages. */
function buildSort({ search, sort }) {
  if (sort) return { ...PRODUCT_SORTS[sort], _id: 1 };
  // A search with no chosen order shows the best match first.
  if (search) return { score: { $meta: 'textScore' }, _id: 1 };
  return { ...PRODUCT_SORTS.newest, _id: 1 };
}

export async function listProducts(query) {
  const page = await findPage(Product, {
    filter: buildFilter(query),
    sort: buildSort(query),
    page: query.page,
    limit: query.limit,
  });
  return mapPage(page, toProduct);
}

export async function getProductBySlug(slug) {
  const product = await Product.findOne({ slug }).lean();
  if (!product) throw notFound('Product not found');
  return toProduct(product);
}

/** The fixed categories of the shop, each with the number of products it holds now. */
export async function listCategories() {
  const counts = await Product.aggregate([
    { $group: { _id: '$category', productCount: { $sum: 1 } } },
  ]);
  const countBySlug = new Map(counts.map((row) => [row._id, row.productCount]));

  return categories.map(({ slug, name, blurb }) => ({
    slug,
    name,
    blurb,
    productCount: countBySlug.get(slug) ?? 0,
  }));
}

/** A "was" price only makes sense when it is above the current price. */
function assertCompareAtPriceIsHigher(compareAtPrice, price) {
  if (typeof compareAtPrice === 'number' && compareAtPrice <= price) {
    throw validationError([
      { field: 'compareAtPrice', message: 'Compare-at price must be higher than the price' },
    ]);
  }
}

function slugTaken(slug) {
  return conflict(`Another product already uses the slug "${slug}"`, [
    { field: 'slug', message: 'This slug is already in use' },
  ]);
}

export async function createProduct(fields) {
  assertCompareAtPriceIsHigher(fields.compareAtPrice, fields.price);

  try {
    const product = await Product.create(fields);
    return toProduct(product.toObject());
  } catch (error) {
    if (isDuplicateKeyError(error)) throw slugTaken(fields.slug);
    throw error;
  }
}

/** Changes only the fields that were sent. Everything else, stock included, is left alone. */
export async function updateProduct(id, changes) {
  const product = await Product.findById(id);
  if (!product) throw notFound('Product not found');

  product.set(changes);
  assertCompareAtPriceIsHigher(product.compareAtPrice, product.price);

  try {
    await product.save();
  } catch (error) {
    if (isDuplicateKeyError(error)) throw slugTaken(changes.slug);
    throw error;
  }
  return toProduct(product.toObject());
}

/** Deletes a product and takes it out of every cart. Past orders keep their own copy. */
export async function deleteProduct(id) {
  const deleted = await Product.findByIdAndDelete(id).lean();
  if (!deleted) throw notFound('Product not found');

  await CartItem.deleteMany({ product: id });
}
