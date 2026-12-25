import { rules } from '../config/store.js';

/** Finds a coupon by its code. Spaces around it and letter case do not matter. */
export function findCoupon(code) {
  const wanted = code.trim().toUpperCase();
  return rules.coupons.find((coupon) => coupon.code === wanted) ?? null;
}

/**
 * The money part of an order, in whole rupees.
 * items: [{ price, quantity }] with prices taken from the database, never from the client.
 * coupon: an entry of rules.coupons, or null. Every coupon of the shop is a percentage.
 */
export function priceOrder(items, coupon) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discount = coupon ? Math.round((subtotal * coupon.value) / 100) : 0;
  // Free shipping is decided on what the customer pays for the goods, after the coupon.
  const shipping = subtotal - discount >= rules.freeShippingOver ? 0 : rules.shippingFee;

  return { subtotal, discount, shipping, total: subtotal - discount + shipping };
}
