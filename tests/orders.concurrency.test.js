import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CHECKOUT_LOCK_EXPIRES_MS,
  acquireCheckoutLock,
  releaseCheckoutLock,
} from '../src/models/CheckoutLock.js';
import { CheckoutLock, Order, Product } from '../src/models/index.js';
import { releaseStock, reserveStock } from '../src/services/inventory.service.js';
import { logger } from '../src/utils/logger.js';
import { SHIPPING_ADDRESS, registerCustomer, setCartItem, useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

const stockOf = async (id) => (await Product.findById(id).lean()).stock;

function order(token) {
  return api.request
    .post('/api/orders')
    .auth(token, { type: 'bearer' })
    .send({ shippingAddress: SHIPPING_ADDRESS });
}

/** Registers customers and gives each of them the same cart. */
async function customersWithCart(names, cart) {
  const customers = await Promise.all(names.map((name) => registerCustomer(api, name)));
  for (const { token } of customers) {
    for (const [productId, quantity] of Object.entries(cart)) {
      await setCartItem(api, token, productId, quantity);
    }
  }
  return customers.map((customer) => customer.token);
}

describe('two customers ordering the last item at the same moment', () => {
  it('lets exactly one order through and never sells more than there is', async () => {
    await Product.updateOne({ _id: 'p09' }, { stock: 1 });
    const [ravi, sana] = await customersWithCart(['Ravi Kumar', 'Sana Khan'], { p09: 1 });

    const responses = await Promise.all([order(ravi), order(sana)]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const refused = responses.find((response) => response.status === 409);
    expect(refused.body.error).toEqual({
      code: 'OUT_OF_STOCK',
      message: 'Oak Planter Stand is out of stock',
      details: [{ field: 'p09', message: 'Oak Planter Stand is out of stock' }],
    });
    expect(await stockOf('p09')).toBe(0);
    expect(await Order.countDocuments()).toBe(1);
  });

  it('keeps the cart of the customer who lost, so they can change it', async () => {
    await Product.updateOne({ _id: 'p09' }, { stock: 1 });
    const tokens = await customersWithCart(['Ravi Kumar', 'Sana Khan'], { p09: 1, p18: 2 });

    const responses = await Promise.all(tokens.map(order));

    const loser = tokens[responses.findIndex((response) => response.status === 409)];
    const cart = await api.request.get('/api/cart').auth(loser, { type: 'bearer' });
    expect(cart.body.cart.items.map((item) => [item.product.id, item.quantity])).toEqual([
      ['p09', 1],
      ['p18', 2],
    ]);
  });
});

describe('many customers and few items', () => {
  it('sells 3 items to exactly 3 of 8 simultaneous buyers', async () => {
    const names = ['Ravi K', 'Sana K', 'Dev P', 'Lina R', 'Omar S', 'Tara M', 'Ishaan B', 'Zoya A'];
    const tokens = await customersWithCart(names, { p04: 1 });
    expect(await stockOf('p04')).toBe(3);

    const responses = await Promise.all(tokens.map(order));

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(3);
    expect(statuses.filter((status) => status === 409)).toHaveLength(5);
    expect(await stockOf('p04')).toBe(0);
    expect(await Order.countDocuments()).toBe(3);
    const numbers = (await Order.find().lean()).map((placed) => placed.orderNumber).sort();
    expect(numbers).toEqual(['LL-000001', 'LL-000002', 'LL-000003']);
  });

  it('never drives stock below zero when quantities differ', async () => {
    await Product.updateOne({ _id: 'p22' }, { stock: 10 });
    const names = ['Ravi K', 'Sana K', 'Dev P', 'Lina R', 'Omar S', 'Tara M'];
    const tokens = await customersWithCart(names, { p22: 4 });

    const responses = await Promise.all(tokens.map(order));

    const placed = responses.filter((response) => response.status === 201).length;
    expect(placed).toBe(2);
    expect(await stockOf('p22')).toBe(2);
  });
});

describe('an order that fails on a later item', () => {
  it('gives back what it had already taken, whoever wins the race', async () => {
    // Each cart holds a plentiful product first and the scarce one second, so the
    // loser has already taken the first product when the second one runs out.
    await Product.updateOne({ _id: 'p09' }, { stock: 1 });
    const tokens = await customersWithCart(['Ravi Kumar', 'Sana Khan', 'Dev Patel'], {
      p18: 3,
      p09: 1,
    });

    const responses = await Promise.all(tokens.map(order));

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409, 409]);
    expect(await stockOf('p09')).toBe(0);
    expect(await stockOf('p18')).toBe(60 - 3);
    const orders = await Order.find().lean();
    expect(orders).toHaveLength(1);
    expect(orders[0].items.map((item) => [item.productId, item.quantity])).toEqual([
      ['p18', 3],
      ['p09', 1],
    ]);
  });
});

describe('reserveStock', () => {
  it('takes every line and returns the updated products in order', async () => {
    const products = await reserveStock([
      { productId: 'p01', quantity: 4 },
      { productId: 'p18', quantity: 10 },
    ]);

    expect(products.map((product) => [product._id, product.stock])).toEqual([
      ['p01', 30],
      ['p18', 50],
    ]);
  });

  it('puts the earlier lines back when a later line is short', async () => {
    const lines = [
      { productId: 'p01', quantity: 4 },
      { productId: 'p18', quantity: 10 },
      { productId: 'p04', quantity: 4 },
      { productId: 'p22', quantity: 1 },
    ];

    await expect(reserveStock(lines)).rejects.toMatchObject({
      status: 409,
      code: 'OUT_OF_STOCK',
      message: 'Only 3 left of Desert Cactus',
      details: [{ field: 'p04', message: 'Only 3 left of Desert Cactus' }],
    });

    expect(await stockOf('p01')).toBe(34);
    expect(await stockOf('p18')).toBe(60);
    expect(await stockOf('p04')).toBe(3);
    expect(await stockOf('p22')).toBe(36);
  });

  it('reports a product that no longer exists', async () => {
    await expect(
      reserveStock([
        { productId: 'p01', quantity: 1 },
        { productId: 'p99', quantity: 1 },
      ]),
    ).rejects.toMatchObject({
      code: 'OUT_OF_STOCK',
      message: 'A product in your cart is no longer sold',
    });
    expect(await stockOf('p01')).toBe(34);
  });

  it('gives 3 units to exactly 3 of 10 simultaneous callers', async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 10 }, () => reserveStock([{ productId: 'p04', quantity: 1 }])),
    );

    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(3);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(7);
    expect(await stockOf('p04')).toBe(0);
  });

  it('leaves no stock stranded when simultaneous two-line reservations collide', async () => {
    await Product.updateOne({ _id: 'p09' }, { stock: 2 });
    const lines = [
      { productId: 'p18', quantity: 5 },
      { productId: 'p09', quantity: 1 },
    ];

    const attempts = await Promise.allSettled(Array.from({ length: 6 }, () => reserveStock(lines)));

    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(2);
    expect(await stockOf('p09')).toBe(0);
    expect(await stockOf('p18')).toBe(60 - 2 * 5);
  });

  it('is undone exactly by releaseStock', async () => {
    const lines = [
      { productId: 'p01', quantity: 4 },
      { productId: 'p04', quantity: 3 },
    ];

    await reserveStock(lines);
    await releaseStock(lines);

    expect(await stockOf('p01')).toBe(34);
    expect(await stockOf('p04')).toBe(3);
  });
});

describe('one customer sending the same cart several times at once', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const userIdOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub;

  it('turns the cart into one order and takes its stock once', async () => {
    const [token] = await customersWithCart(['Ravi Kumar'], { p01: 2, p18: 1 });

    const responses = await Promise.all([order(token), order(token), order(token)]);

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    // The others were refused while the first one ran, or found the cart already empty.
    for (const response of responses.filter((answer) => answer.status !== 201)) {
      expect(['CONFLICT', 'VALIDATION_ERROR']).toContain(response.body.error.code);
    }
    expect(await Order.countDocuments()).toBe(1);
    expect(await stockOf('p01')).toBe(34 - 2);
    expect(await stockOf('p18')).toBe(60 - 1);
    expect(await CheckoutLock.countDocuments()).toBe(0);
  });

  it('answers CONFLICT while a checkout of the same customer is running, and keeps the cart', async () => {
    const [token] = await customersWithCart(['Ravi Kumar'], { p01: 2 });
    const lockedAt = await acquireCheckoutLock(userIdOf(token));

    const refused = await order(token);

    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({
      code: 'CONFLICT',
      message:
        'This cart is already being turned into an order. Check your orders before you try again.',
      details: [],
    });
    expect(await stockOf('p01')).toBe(34);
    expect(await Order.countDocuments()).toBe(0);

    await releaseCheckoutLock(userIdOf(token), lockedAt);
    expect((await order(token)).status).toBe(201);
  });

  it('does not hold up other customers', async () => {
    const [ravi, sana] = await customersWithCart(['Ravi Kumar', 'Sana Khan'], { p01: 1 });
    await acquireCheckoutLock(userIdOf(ravi));

    expect((await order(sana)).status).toBe(201);
  });

  it('takes over a lock left behind by a checkout that never finished', async () => {
    const [token] = await customersWithCart(['Ravi Kumar'], { p01: 1 });
    await CheckoutLock.create({
      _id: userIdOf(token),
      lockedAt: new Date(Date.now() - CHECKOUT_LOCK_EXPIRES_MS - 1000),
    });

    const response = await order(token);

    expect(response.status).toBe(201);
    expect(await CheckoutLock.countDocuments()).toBe(0);
  });

  it('releases the lock after a refused order, so the customer can fix the cart and retry', async () => {
    await Product.updateOne({ _id: 'p04' }, { stock: 1 });
    const [token] = await customersWithCart(['Ravi Kumar'], { p04: 1 });
    await Product.updateOne({ _id: 'p04' }, { stock: 0 });

    expect((await order(token)).status).toBe(409);
    expect(await CheckoutLock.countDocuments()).toBe(0);

    await setCartItem(api, token, 'p04', 0);
    await setCartItem(api, token, 'p01', 1);
    expect((await order(token)).status).toBe(201);
  });

  it('still answers with the order when the lock cannot be removed', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    vi.spyOn(CheckoutLock, 'deleteOne').mockRejectedValueOnce(new Error('connection lost'));
    const [token] = await customersWithCart(['Ravi Kumar'], { p01: 1 });

    const response = await order(token);

    expect(response.status).toBe(201);
    expect(logged).toHaveBeenCalledWith('Could not release the checkout lock', expect.any(Error));
  });

  it('passes on a database failure while taking the lock', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    vi.spyOn(CheckoutLock, 'updateOne').mockRejectedValueOnce(new Error('connection lost'));
    const [token] = await customersWithCart(['Ravi Kumar'], { p01: 1 });

    const response = await order(token);

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL');
    expect(logged).toHaveBeenCalledTimes(1);
    expect(await stockOf('p01')).toBe(34);
  });
});

describe('placing an order when saving it fails', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('puts the stock back and keeps the cart', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const [token] = await customersWithCart(['Ravi Kumar'], { p01: 2 });
    // An order with this number already exists, so the next one cannot be saved.
    await Order.collection.insertOne({ orderNumber: 'LL-000001' });

    const response = await order(token);

    // The unexpected failure is a 500 for the client and a log line for us...
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL');
    expect(logged).toHaveBeenCalledTimes(1);
    // ...and the stock that was already taken is back.
    expect(await stockOf('p01')).toBe(34);
    const cart = await api.request.get('/api/cart').auth(token, { type: 'bearer' });
    expect(cart.body.cart.items).toHaveLength(1);
  });
});
