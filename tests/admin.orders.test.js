import { describe, expect, it } from 'vitest';

import { Order, Product, User } from '../src/models/index.js';
import { placeOrder, registerCustomer, signIn, useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

const withToken = (call, token) => call.auth(token, { type: 'bearer' });
const stockOf = async (id) => (await Product.findById(id).lean()).stock;
const numbersOf = (response) => response.body.items.map((order) => order.orderNumber);

function listOrders(token, query = '') {
  return withToken(api.request.get(`/api/admin/orders${query}`), token);
}

function setStatus(token, orderId, status) {
  return withToken(api.request.patch(`/api/admin/orders/${orderId}/status`), token).send({
    status,
  });
}

/**
 * Three orders: LL-000001 by Asha (then packed), LL-000002 by Ravi Kumar and
 * LL-000003 by Asha (then cancelled).
 */
async function threeOrders() {
  const asha = await signIn(api, 'customer');
  const ravi = await registerCustomer(api, 'Ravi Kumar');
  const first = (await placeOrder(api, asha, { p18: 1 })).body.order;
  const second = (await placeOrder(api, ravi.token, { p01: 2 })).body.order;
  const third = (await placeOrder(api, asha, { p21: 1 })).body.order;
  await Order.updateOne({ _id: first.id }, { status: 'packed' });
  await Order.updateOne({ _id: third.id }, { status: 'cancelled' });
  return { first, second, third, ravi: ravi.user };
}

describe('who may use the staff order endpoints', () => {
  it('answers UNAUTHENTICATED without a token', async () => {
    const list = await api.request.get('/api/admin/orders');
    const change = await api.request
      .patch('/api/admin/orders/64b7f0c2a1d3e4f5a6b7c8d9/status')
      .send({ status: 'packed' });

    for (const response of [list, change]) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('answers FORBIDDEN to a customer', async () => {
    const customer = await signIn(api, 'customer');

    const response = await listOrders(customer);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: {
        code: 'FORBIDDEN',
        message: 'This action needs the support role or higher',
        details: [],
      },
    });
  });

  it.each(['support', 'manager', 'admin'])('lets %s read the orders', async (role) => {
    const response = await listOrders(await signIn(api, role));

    expect(response.status).toBe(200);
  });

  it('lets support read but not change an order', async () => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p18: 1 })).body;
    const support = await signIn(api, 'support');

    const response = await setStatus(support, order.id, 'packed');

    expect(response.status).toBe(403);
    expect(response.body.error).toEqual({
      code: 'FORBIDDEN',
      message: 'This action needs the manager role or higher',
      details: [],
    });
    expect((await Order.findById(order.id).lean()).status).toBe('placed');
  });

  it.each(['manager', 'admin'])('lets %s change an order', async (role) => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p18: 1 })).body;

    const response = await setStatus(await signIn(api, role), order.id, 'packed');

    expect(response.status).toBe(200);
  });
});

describe('GET /api/admin/orders', () => {
  it('lists every order, newest first, each with its customer', async () => {
    const { second, ravi } = await threeOrders();
    const support = await signIn(api, 'support');

    const response = await listOrders(support);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ page: 1, limit: 12, total: 3, totalPages: 1 });
    expect(numbersOf(response)).toEqual(['LL-000003', 'LL-000002', 'LL-000001']);
    expect(response.body.items[1]).toEqual({
      ...second,
      customer: { id: ravi.id, name: 'Ravi Kumar', email: 'ravi.kumar@example.com' },
    });
    expect(response.body.items[0].customer).toEqual({
      id: expect.any(String),
      name: 'Asha Verma',
      email: 'asha@leafledger.example',
    });
  });

  it('filters by status', async () => {
    await threeOrders();
    const support = await signIn(api, 'support');

    expect(numbersOf(await listOrders(support, '?status=placed'))).toEqual(['LL-000002']);
    expect(numbersOf(await listOrders(support, '?status=packed'))).toEqual(['LL-000001']);
    expect(numbersOf(await listOrders(support, '?status=cancelled'))).toEqual(['LL-000003']);
    expect(numbersOf(await listOrders(support, '?status=delivered'))).toEqual([]);
  });

  it('refuses a status that does not exist', async () => {
    const response = await listOrders(await signIn(api, 'support'), '?status=lost');

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([
      {
        field: 'status',
        message: 'Status must be one of: placed, packed, shipped, delivered, cancelled',
      },
    ]);
  });

  it.each([
    ['an order number', 'LL-000002', ['LL-000002']],
    ['part of an order number, in any case', 'll-00000', ['LL-000003', 'LL-000002', 'LL-000001']],
    ['a customer name', 'ravi', ['LL-000002']],
    ['part of a customer name', 'Verma', ['LL-000003', 'LL-000001']],
    ['a customer email', 'asha@leafledger.example', ['LL-000003', 'LL-000001']],
    ['part of an email', 'example.com', ['LL-000002']],
    ['text nobody matches', 'zzz', []],
  ])('searches by %s', async (_, search, expected) => {
    await threeOrders();
    const support = await signIn(api, 'support');

    const response = await listOrders(support, `?search=${encodeURIComponent(search)}`);

    expect(numbersOf(response)).toEqual(expected);
  });

  it('treats the search as plain text, not as a pattern', async () => {
    await threeOrders();
    const support = await signIn(api, 'support');

    expect(numbersOf(await listOrders(support, `?search=${encodeURIComponent('.*')}`))).toEqual([]);
    expect(
      numbersOf(await listOrders(support, `?search=${encodeURIComponent('LL-00000(1')}`)),
    ).toEqual([]);
  });

  it('combines status and search', async () => {
    await threeOrders();
    const support = await signIn(api, 'support');

    const response = await listOrders(support, '?status=cancelled&search=asha');

    expect(numbersOf(response)).toEqual(['LL-000003']);
  });

  it('pages through the list', async () => {
    await threeOrders();
    const support = await signIn(api, 'support');

    const response = await listOrders(support, '?limit=2&page=2');

    expect(response.body).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(numbersOf(response)).toEqual(['LL-000001']);
  });

  it('shows customer null for an order whose account is gone', async () => {
    const { ravi } = await threeOrders();
    await User.deleteOne({ _id: ravi.id });

    const response = await listOrders(await signIn(api, 'support'), '?status=placed');

    expect(response.body.items[0]).toMatchObject({ orderNumber: 'LL-000002', customer: null });
  });
});

describe('PATCH /api/admin/orders/:id/status', () => {
  it('moves an order from placed to packed, shipped and delivered, keeping the history', async () => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p01: 2 })).body;
    const manager = await signIn(api, 'manager');

    const packed = await setStatus(manager, order.id, 'packed');
    const shipped = await setStatus(manager, order.id, 'shipped');
    const delivered = await setStatus(manager, order.id, 'delivered');

    expect([packed, shipped, delivered].map((response) => response.status)).toEqual([
      200, 200, 200,
    ]);
    expect(packed.body.order).toMatchObject({ id: order.id, status: 'packed' });
    expect(delivered.body.order.status).toBe('delivered');
    expect(delivered.body.order.statusHistory.map((entry) => entry.status)).toEqual([
      'placed',
      'packed',
      'shipped',
      'delivered',
    ]);
    const times = delivered.body.order.statusHistory.map((entry) => Date.parse(entry.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(delivered.body.order).not.toHaveProperty('customer');
    expect(await stockOf('p01')).toBe(32);
  });

  it.each([
    ['placed', 'shipped'],
    ['placed', 'delivered'],
    ['packed', 'delivered'],
    ['packed', 'placed'],
    ['shipped', 'packed'],
    ['shipped', 'cancelled'],
    ['delivered', 'cancelled'],
    ['delivered', 'shipped'],
    ['cancelled', 'placed'],
    ['cancelled', 'packed'],
  ])('answers CONFLICT for %s -> %s', async (from, to) => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p01: 2 })).body;
    await Order.updateOne({ _id: order.id }, { status: from });

    const response = await setStatus(await signIn(api, 'manager'), order.id, to);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: `An order that is ${from} cannot become ${to}`,
        details: [],
      },
    });
    const stored = await Order.findById(order.id).lean();
    expect(stored.status).toBe(from);
    expect(stored.statusHistory).toHaveLength(1);
  });

  it('answers CONFLICT when the order already has that status', async () => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p01: 2 })).body;

    const response = await setStatus(await signIn(api, 'manager'), order.id, 'placed');

    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe('The order is already placed');
  });

  it.each(['placed', 'packed'])('cancels a %s order and puts the stock back', async (from) => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p01: 2, p04: 1 })).body;
    await Order.updateOne({ _id: order.id }, { status: from });

    const response = await setStatus(await signIn(api, 'manager'), order.id, 'cancelled');

    expect(response.status).toBe(200);
    expect(response.body.order.status).toBe('cancelled');
    expect(await stockOf('p01')).toBe(34);
    expect(await stockOf('p04')).toBe(3);
  });

  it('applies the same change only once when it arrives twice at the same moment', async () => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p01: 2 })).body;
    const manager = await signIn(api, 'manager');

    const responses = await Promise.all([
      setStatus(manager, order.id, 'packed'),
      setStatus(manager, order.id, 'packed'),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const stored = await Order.findById(order.id).lean();
    expect(stored.statusHistory.map((entry) => entry.status)).toEqual(['placed', 'packed']);
  });

  it('puts the stock back only once when two cancellations arrive together', async () => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p01: 2 })).body;
    const manager = await signIn(api, 'manager');

    const responses = await Promise.all([
      setStatus(manager, order.id, 'cancelled'),
      setStatus(manager, order.id, 'cancelled'),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await stockOf('p01')).toBe(34);
  });

  it.each([
    [{}, 'Status is required'],
    [{ status: 'lost' }, 'Status must be one of: placed, packed, shipped, delivered, cancelled'],
    [{ status: 5 }, 'Status must be one of: placed, packed, shipped, delivered, cancelled'],
  ])('refuses the body %o', async (body, message) => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p18: 1 })).body;
    const manager = await signIn(api, 'manager');

    const response = await withToken(
      api.request.patch(`/api/admin/orders/${order.id}/status`),
      manager,
    ).send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([{ field: 'status', message }]);
  });

  it.each(['64b7f0c2a1d3e4f5a6b7c8d9', 'not-an-id'])(
    'answers NOT_FOUND for the unknown order %s',
    async (id) => {
      const response = await setStatus(await signIn(api, 'manager'), id, 'packed');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: 'NOT_FOUND', message: 'Order not found', details: [] },
      });
    },
  );
});
