import bcrypt from 'bcryptjs';

import { catalogue, demoUsers } from '../config/store.js';
import { Product, User } from '../models/index.js';

/**
 * Loads the sample data: the 24 catalogue products and the four demo users.
 * Safe to run again: it restores those products and accounts to their original
 * state and leaves everything else (other users, products, carts, orders) alone.
 */
export async function seedDatabase({ bcryptRounds }) {
  const ids = catalogue.map((product) => product.id);
  const slugs = catalogue.map((product) => product.slug);
  await Product.deleteMany({ $or: [{ _id: { $in: ids } }, { slug: { $in: slugs } }] });
  await Product.insertMany(catalogue.map(({ id, ...fields }) => ({ _id: id, ...fields })));

  for (const { name, email, password, role } of demoUsers) {
    const passwordHash = await bcrypt.hash(password, bcryptRounds);
    await User.updateOne({ email }, { $set: { name, role, passwordHash } }, { upsert: true });
  }

  return { products: catalogue.length, users: demoUsers.length };
}
