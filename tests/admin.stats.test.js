import { describe, expect, it } from 'vitest';

import { catalogue } from '../src/config/store.js';
import { Order, Product } from '../src/models/index.js';
import { placeOrder, registerCustomer, signIn, useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

function getStats(token) {
  return api.request.get('/api/admin/stats').auth(token, { type: 'bearer' });
}

describe('GET /api/admin/stats', () => {
  it('answers UNAUTHENTICATED without a token and FORBIDDEN to a customer', async () => {
    const anonymous = await api.request.get('/api/admin/stats');
    const customer = await getStats(await signIn(api, 'customer'));

    expect(anonymous.status).toBe(401);
    expect(customer.status).toBe(403);
    expect(customer.body.error.code).toBe('FORBIDDEN');
  });

  it.each(['support', 'manager', 'admin'])('can be read by %s', async (role) => {
    expect((await getStats(await signIn(api, role))).status).toBe(200);
  });

  it('is all zeros before the first order, with the low-stock products of the catalogue', async () => {
    const response = await getStats(await signIn(api, 'support'));

    expect(response.body).toMatchObject({
      revenue: 0,
      orderCount: 0,
      averageOrderValue: 0,
      ordersByStatus: { placed: 0, packed: 0, shipped: 0, delivered: 0, cancelled: 0 },
      topProducts: [],
    });
    expect(response.body.lowStock.map((product) => [product.slug, product.stock])).toEqual([
      ['peace-lily', 0],
      ['desert-cactus', 3],
      ['walnut-pen-tray', 4],
      ['speckled-mug', 5],
    ]);
  });

  it('returns low-stock products in full, emptiest first, up to and including 5 units', async () => {
    await Product.updateOne({ _id: 'p01' }, { stock: 5 });
    await Product.updateOne({ _id: 'p02' }, { stock: 6 });

    const response = await getStats(await signIn(api, 'support'));

    const peaceLily = catalogue.find((product) => product.slug === 'peace-lily');
    expect(response.body.lowStock[0]).toEqual({
      ...peaceLily,
      createdAt: `${peaceLily.createdAt}T00:00:00.000Z`,
    });
    expect(response.body.lowStock.map((product) => product.id)).toEqual([
      'p06',
      'p04',
      'p17',
      'p01',
      'p23',
    ]);
  });

  it('adds up orders, leaving cancelled ones out of revenue and best sellers', async () => {
    const asha = await signIn(api, 'customer');
    const { token: ravi } = await registerCustomer(api);

    // LL-000001: 2 x Snake Plant (549) + 1 x Dot Grid Notebook (399) = 1497, free shipping.
    const first = (await placeOrder(api, asha, { p01: 2, p18: 1 })).body.order;
    // LL-000002: 3 x Dot Grid Notebook = 1197, minus 120 (WELCOME10) = 1077, free shipping.
    const second = (await placeOrder(api, ravi, { p18: 3 }, { couponCode: 'WELCOME10' })).body
      .order;
    // LL-000003: 1 x Gel Pen Set (299) + 79 shipping = 378.
    const third = (await placeOrder(api, asha, { p21: 1 })).body.order;
    // LL-000004: 5 x Arc Desk Lamp = 9495, cancelled below.
    const fourth = (await placeOrder(api, ravi, { p12: 5 })).body.order;

    expect([first.total, second.total, third.total, fourth.total]).toEqual([1497, 1077, 378, 9495]);
    await Order.updateOne({ _id: first.id }, { status: 'delivered' });
    await Order.updateOne({ _id: second.id }, { status: 'packed' });
    await api.request.post(`/api/orders/${fourth.id}/cancel`).auth(ravi, { type: 'bearer' });

    const response = await getStats(await signIn(api, 'manager'));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      revenue: 1497 + 1077 + 378,
      orderCount: 4,
      averageOrderValue: 984,
      ordersByStatus: { placed: 1, packed: 1, shipped: 0, delivered: 1, cancelled: 1 },
      topProducts: [
        { productId: 'p18', name: 'Dot Grid Notebook', unitsSold: 4, revenue: 1596 },
        { productId: 'p01', name: 'Snake Plant', unitsSold: 2, revenue: 1098 },
        { productId: 'p21', name: 'Gel Pen Set of 3', unitsSold: 1, revenue: 299 },
      ],
    });
    const counts = Object.values(response.body.ordersByStatus);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(response.body.orderCount);
  });

  it('rounds the average order value to a whole rupee', async () => {
    const token = await signIn(api, 'customer');
    await placeOrder(api, token, { p18: 1 });
    await placeOrder(api, token, { p21: 1 });
    await placeOrder(api, token, { p21: 1 });

    const response = await getStats(await signIn(api, 'support'));

    // 478 + 378 + 378 = 1234, and 1234 / 3 = 411.33...
    expect(response.body.revenue).toBe(1234);
    expect(response.body.averageOrderValue).toBe(411);
  });

  it('lists at most five best sellers, by units, then revenue', async () => {
    const token = await signIn(api, 'customer');
    await placeOrder(api, token, { p18: 3, p21: 3, p22: 2, p07: 2, p03: 1, p24: 1, p10: 1 });

    const response = await getStats(await signIn(api, 'support'));

    expect(
      response.body.topProducts.map((entry) => [entry.productId, entry.unitsSold, entry.revenue]),
    ).toEqual([
      ['p18', 3, 1197],
      ['p21', 3, 897],
      ['p22', 2, 898],
      ['p07', 2, 498],
      ['p24', 1, 899],
    ]);
  });

  it('keeps counting a product after it was renamed or deleted, under its latest name', async () => {
    const token = await signIn(api, 'customer');
    await placeOrder(api, token, { p18: 1 });
    await Product.updateOne({ _id: 'p18' }, { name: 'Dot Grid Notebook A5' });
    await placeOrder(api, token, { p18: 2 });
    await Product.deleteOne({ _id: 'p18' });

    const response = await getStats(await signIn(api, 'support'));

    expect(response.body.topProducts).toEqual([
      { productId: 'p18', name: 'Dot Grid Notebook A5', unitsSold: 3, revenue: 1197 },
    ]);
  });
});
