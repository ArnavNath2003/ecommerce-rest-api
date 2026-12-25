import { CartItem, Product } from '../models/index.js';
import { notFound, outOfStock } from '../utils/ApiError.js';
import { toCart } from '../utils/serializers.js';
import { shortageMessage } from './inventory.service.js';

/**
 * The lines of a user's cart with their products, in the order they were added.
 * A product deleted since then is left out.
 */
export async function loadCartLines(userId) {
  const lines = await CartItem.find({ user: userId })
    .sort({ createdAt: 1, _id: 1 })
    .populate('product')
    .lean();
  return lines.filter((line) => line.product);
}

export async function getCart(userId) {
  return toCart(await loadCartLines(userId));
}

/**
 * Sets the quantity of one product in the cart: the new amount, not an amount to add,
 * so repeating the request changes nothing. Quantity 0 removes the line.
 */
export async function setCartQuantity(userId, productId, quantity) {
  if (quantity === 0) {
    await CartItem.deleteOne({ user: userId, product: productId });
    return getCart(userId);
  }

  const product = await Product.findById(productId).lean();
  if (!product) throw notFound('Product not found');
  if (quantity > product.stock) {
    const message = shortageMessage(product);
    throw outOfStock(message, [{ field: 'quantity', message }]);
  }

  // One upsert on the unique (user, product) index: two taps never create two lines.
  await CartItem.updateOne(
    { user: userId, product: productId },
    { $set: { quantity } },
    { upsert: true },
  );
  return getCart(userId);
}

export async function clearCart(userId) {
  await CartItem.deleteMany({ user: userId });
  return toCart([]);
}
