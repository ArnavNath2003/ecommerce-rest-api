import * as cartService from '../services/cart.service.js';
import { validateCartQuantity } from '../validation/cart.validation.js';

/** GET /api/cart */
export async function getCart(req, res) {
  res.json({ cart: await cartService.getCart(req.user.id) });
}

/** PUT /api/cart/items/:productId */
export async function setItemQuantity(req, res) {
  const quantity = validateCartQuantity(req.body);
  const cart = await cartService.setCartQuantity(req.user.id, req.params.productId, quantity);
  res.json({ cart });
}

/** DELETE /api/cart */
export async function clearCart(req, res) {
  res.json({ cart: await cartService.clearCart(req.user.id) });
}
