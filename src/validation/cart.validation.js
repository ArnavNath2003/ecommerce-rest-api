import { rules } from '../config/store.js';
import { readBody } from './reader.js';

/** PUT /api/cart/items/:productId. Quantity 0 means "remove the item". */
export function validateCartQuantity(body) {
  const reader = readBody(body);
  const quantity = reader.integer('quantity', { min: 0, max: rules.maxQuantityPerItem });
  reader.assertValid();
  return quantity;
}
