import mongoose from 'mongoose';

import { isDuplicateKeyError } from '../utils/mongoErrors.js';

/**
 * Exists while one customer's checkout runs; its _id is the customer's user id. It
 * stops two requests with the same cart (a double click, a retry) from both turning
 * that one cart into an order.
 */
const checkoutLockSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId },
  lockedAt: { type: Date, required: true },
});

export const CheckoutLock = mongoose.model('CheckoutLock', checkoutLockSchema);

/** A lock this old was left by a process that stopped mid-checkout, and is taken over. */
export const CHECKOUT_LOCK_EXPIRES_MS = 30000;

/**
 * Takes the checkout lock of a user. Resolves to the time the lock was taken, which
 * releaseCheckoutLock needs, or to null while another checkout of the user holds it.
 *
 * One upsert decides. It matches only an expired lock, so while a live lock exists the
 * upsert tries to insert a second document with the same _id, and MongoDB's unique
 * _id index refuses it. Two requests arriving together cannot both succeed.
 */
export async function acquireCheckoutLock(userId) {
  const lockedAt = new Date();
  const expiredBefore = new Date(lockedAt.getTime() - CHECKOUT_LOCK_EXPIRES_MS);

  try {
    await CheckoutLock.updateOne(
      { _id: userId, lockedAt: { $lt: expiredBefore } },
      { $set: { lockedAt } },
      { upsert: true },
    );
    return lockedAt;
  } catch (error) {
    if (isDuplicateKeyError(error)) return null;
    throw error;
  }
}

/** Removes the lock, unless it expired in the meantime and now belongs to another checkout. */
export async function releaseCheckoutLock(userId, lockedAt) {
  await CheckoutLock.deleteOne({ _id: userId, lockedAt });
}
