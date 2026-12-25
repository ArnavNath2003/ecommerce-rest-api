import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';

import { catalogue, demoUsers } from '../src/config/store.js';
import { seedDatabase } from '../src/db/seed.js';
import { CartItem, Order, Product, User } from '../src/models/index.js';
import { placeOrder, registerCustomer, setCartItem, signIn, useApi } from './support/api.js';
import { TEST_BCRYPT_ROUNDS, useDatabase } from './support/database.js';

// useDatabase() seeds before every test, so each test starts from a seeded database.
useDatabase();
const api = useApi();

const seedAgain = () => seedDatabase({ bcryptRounds: TEST_BCRYPT_ROUNDS });

describe('seedDatabase', () => {
  it('loads the 24 catalogue products exactly as they are in catalogue.json', async () => {
    const products = await Product.find().sort({ _id: 1 }).lean();

    expect(products).toHaveLength(24);
    for (const [index, product] of products.entries()) {
      const { id, createdAt, ...fields } = catalogue[index];
      expect(product).toMatchObject({ _id: id, ...fields });
      expect(product.createdAt).toEqual(new Date(createdAt));
    }
  });

  it('creates the four demo users with hashed passwords', async () => {
    const users = await User.find().select('+passwordHash').lean();

    expect(users).toHaveLength(4);
    for (const demo of demoUsers) {
      const user = users.find((entry) => entry.email === demo.email);
      expect(user).toMatchObject({ name: demo.name, role: demo.role });
      expect(user.passwordHash).not.toBe(demo.password);
      expect(await bcrypt.compare(demo.password, user.passwordHash)).toBe(true);
    }
  });

  it('reports what it loaded', async () => {
    expect(await seedAgain()).toEqual({ products: 24, users: 4 });
  });

  it('can run again without duplicating anything, and keeps the user ids', async () => {
    const idsBefore = (await User.find().sort({ email: 1 }).lean()).map((user) => String(user._id));

    await seedAgain();
    await seedAgain();

    const idsAfter = (await User.find().sort({ email: 1 }).lean()).map((user) => String(user._id));
    expect(idsAfter).toEqual(idsBefore);
    expect(await Product.countDocuments()).toBe(24);
  });

  it('restores catalogue products and demo accounts that were changed or deleted', async () => {
    await Product.updateOne({ _id: 'p01' }, { price: 1, stock: 0, name: 'Changed' });
    await Product.deleteOne({ _id: 'p02' });
    await User.updateOne(
      { email: 'manager@leafledger.example' },
      { role: 'customer', name: 'Changed', passwordHash: 'not-a-hash' },
    );
    await User.deleteOne({ email: 'support@leafledger.example' });

    await seedAgain();

    expect(await Product.findById('p01').lean()).toMatchObject({
      price: 549,
      stock: 34,
      name: 'Snake Plant',
    });
    expect(await Product.findById('p02').lean()).toMatchObject({ slug: 'monstera-deliciosa' });
    expect(await signIn(api, 'manager')).toEqual(expect.any(String));
    expect(await signIn(api, 'support')).toEqual(expect.any(String));
  });

  it('leaves other users, products, carts and orders alone', async () => {
    const { token, user } = await registerCustomer(api, 'Ravi Kumar');
    await placeOrder(api, token, { p18: 1 });
    await setCartItem(api, token, 'p21', 2);
    await Product.create({
      slug: 'extra-product',
      name: 'Extra Product',
      category: 'desk',
      price: 100,
      stock: 1,
      shortDescription: 'Not part of the catalogue.',
      description: 'A product a manager added later.',
      art: catalogue[0].art,
    });

    await seedAgain();

    expect(await User.findById(user.id).lean()).toMatchObject({ email: 'ravi.kumar@example.com' });
    expect(await Order.countDocuments()).toBe(1);
    expect(await CartItem.countDocuments()).toBe(1);
    expect(await Product.countDocuments()).toBe(25);
  });

  it('takes back a catalogue slug that another product was given', async () => {
    await Product.deleteOne({ _id: 'p01' });
    await Product.create({
      slug: 'snake-plant',
      name: 'Another Snake Plant',
      category: 'plants',
      price: 100,
      stock: 1,
      shortDescription: 'Uses the slug of a catalogue product.',
      description: 'Uses the slug of a catalogue product.',
      art: catalogue[0].art,
    });

    await seedAgain();

    const owners = await Product.find({ slug: 'snake-plant' }).lean();
    expect(owners.map((product) => product._id)).toEqual(['p01']);
  });
});
