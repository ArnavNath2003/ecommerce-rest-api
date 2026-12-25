import { Product } from '../models/index.js';
import { outOfStock } from '../utils/ApiError.js';

/** "Only 2 left of Desert Cactus" or "Peace Lily is out of stock". */
export function shortageMessage(product) {
  return product.stock > 0
    ? `Only ${product.stock} left of ${product.name}`
    : `${product.name} is out of stock`;
}

/**
 * Takes stock for every line of an order, or for none of them.
 *
 * A standalone MongoDB has no multi-document transactions, so each line is one
 * atomic update that only matches while enough stock is left:
 *   { _id, stock: { $gte: quantity } }  ->  { $inc: { stock: -quantity } }
 * When two customers want the last item, the database lets exactly one update match.
 * If a later line fails, the lines already taken are put back before the error is
 * thrown, so a failed order leaves the stock as it found it.
 *
 * lines: [{ productId, quantity }]. Returns the updated products in the same order.
 */
export async function reserveStock(lines) {
  const reserved = [];

  for (const { productId, quantity } of lines) {
    const product = await Product.findOneAndUpdate(
      { _id: productId, stock: { $gte: quantity } },
      { $inc: { stock: -quantity } },
      { returnDocument: 'after' },
    ).lean();

    if (!product) {
      await releaseStock(lines.slice(0, reserved.length));
      throw await shortageError(productId);
    }
    reserved.push(product);
  }

  return reserved;
}

/** Puts stock back: the undo of reserveStock, also used when an order is cancelled. */
export async function releaseStock(lines) {
  await Promise.all(
    lines.map(({ productId, quantity }) =>
      Product.updateOne({ _id: productId }, { $inc: { stock: quantity } }),
    ),
  );
}

async function shortageError(productId) {
  const product = await Product.findById(productId).lean();
  const message = product ? shortageMessage(product) : 'A product in your cart is no longer sold';
  return outOfStock(message, [{ field: productId, message }]);
}
