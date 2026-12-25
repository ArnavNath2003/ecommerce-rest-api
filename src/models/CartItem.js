import mongoose from 'mongoose';

import { rules } from '../config/store.js';

/**
 * One line of one user's cart. A cart is simply every CartItem of a user; keeping
 * each line as its own document lets "set the quantity" be a single atomic upsert.
 */
const cartItemSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    product: { type: String, ref: 'Product', required: true },
    quantity: { type: Number, required: true, min: 1, max: rules.maxQuantityPerItem },
  },
  { timestamps: true },
);

// At most one line per product in a cart, however many requests arrive together.
cartItemSchema.index({ user: 1, product: 1 }, { unique: true });
// Deleting a product removes it from every cart.
cartItemSchema.index({ product: 1 });

export const CartItem = mongoose.model('CartItem', cartItemSchema);
