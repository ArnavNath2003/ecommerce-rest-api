import * as orderService from '../services/order.service.js';
import { validateOrderInput, validateOwnOrderQuery } from '../validation/order.validation.js';

/** POST /api/orders */
export async function placeOrder(req, res) {
  const input = validateOrderInput(req.body);
  const order = await orderService.placeOrder(req.user.id, input);
  res.status(201).json({ order });
}

/** GET /api/orders */
export async function listOwnOrders(req, res) {
  const pagination = validateOwnOrderQuery(req.query);
  res.json(await orderService.listOwnOrders(req.user.id, pagination));
}

/** GET /api/orders/:id */
export async function getOrder(req, res) {
  res.json({ order: await orderService.getOrder(req.params.id, req.user) });
}

/** POST /api/orders/:id/cancel */
export async function cancelOrder(req, res) {
  res.json({ order: await orderService.cancelOwnOrder(req.params.id, req.user) });
}
