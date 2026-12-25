import * as orderService from '../services/order.service.js';
import * as productService from '../services/product.service.js';
import { getStats } from '../services/stats.service.js';
import * as userService from '../services/user.service.js';
import { validateOrderStatus, validateStaffOrderQuery } from '../validation/order.validation.js';
import { validateNewProduct, validateProductChanges } from '../validation/product.validation.js';
import { validateRoleChange, validateUserQuery } from '../validation/user.validation.js';

/** GET /api/admin/orders */
export async function listOrders(req, res) {
  const query = validateStaffOrderQuery(req.query);
  res.json(await orderService.listAllOrders(query));
}

/** PATCH /api/admin/orders/:id/status */
export async function changeOrderStatus(req, res) {
  const status = validateOrderStatus(req.body);
  res.json({ order: await orderService.changeOrderStatus(req.params.id, status) });
}

/** POST /api/admin/products */
export async function createProduct(req, res) {
  const fields = validateNewProduct(req.body);
  res.status(201).json({ product: await productService.createProduct(fields) });
}

/** PUT /api/admin/products/:id */
export async function updateProduct(req, res) {
  const changes = validateProductChanges(req.body);
  res.json({ product: await productService.updateProduct(req.params.id, changes) });
}

/** DELETE /api/admin/products/:id */
export async function deleteProduct(req, res) {
  await productService.deleteProduct(req.params.id);
  res.status(204).end();
}

/** GET /api/admin/stats */
export async function stats(req, res) {
  res.json(await getStats());
}

/** GET /api/admin/users */
export async function listUsers(req, res) {
  const query = validateUserQuery(req.query);
  res.json(await userService.listUsers(query));
}

/** PATCH /api/admin/users/:id/role */
export async function changeUserRole(req, res) {
  const role = validateRoleChange(req.body);
  res.json({ user: await userService.changeUserRole(req.params.id, role, req.user) });
}
