import * as productService from '../services/product.service.js';
import { validateProductQuery } from '../validation/product.validation.js';

/** GET /api/categories */
export async function listCategories(req, res) {
  res.json({ items: await productService.listCategories() });
}

/** GET /api/products */
export async function listProducts(req, res) {
  const query = validateProductQuery(req.query);
  res.json(await productService.listProducts(query));
}

/** GET /api/products/:slug */
export async function getProduct(req, res) {
  res.json({ product: await productService.getProductBySlug(req.params.slug) });
}
