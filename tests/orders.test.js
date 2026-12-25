import { describe, expect, it } from 'vitest';

import { CartItem, Order, Product } from '../src/models/index.js';
import {
  SHIPPING_ADDRESS,
  placeOrder,
  registerCustomer,
  setCartItem,
  signIn,
  useApi,
} from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

const stockOf = async (id) => (await Product.findById(id).lean()).stock;
const withToken = (call, token) => call.auth(token, { type: 'bearer' });

function expectValidationError(response, details) {
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(response.body.error.details).toEqual(details);
}

describe('orders need a signed-in user', () => {
  it.each([
    ['post', '/api/orders'],
    ['get', '/api/orders'],
    ['get', '/api/orders/64b7f0c2a1d3e4f5a6b7c8d9'],
    ['post', '/api/orders/64b7f0c2a1d3e4f5a6b7c8d9/cancel'],
  ])('%s %s answers UNAUTHENTICATED without a token', async (method, path) => {
    const response = await api.request[method](path);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('POST /api/orders', () => {
  it('turns the cart into an order in the shape of the contract', async () => {
    const token = await signIn(api, 'customer');
    const me = (await withToken(api.request.get('/api/auth/me'), token)).body.user;

    const response = await placeOrder(api, token, { p01: 2, p18: 1 });

    expect(response.status).toBe(201);
    expect(response.body.order).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      orderNumber: 'LL-000001',
      userId: me.id,
      items: [
        {
          productId: 'p01',
          slug: 'snake-plant',
          name: 'Snake Plant',
          price: 549,
          quantity: 2,
          art: {
            kind: 'plant-snake',
            colors: {
              bg: '#E4EDE0',
              a: '#2F6B4F',
              b: '#4C8C63',
              c: '#C8643C',
              d: '#A64F2C',
              e: '#CFE3B4',
            },
          },
        },
        {
          productId: 'p18',
          slug: 'dot-grid-notebook',
          name: 'Dot Grid Notebook',
          price: 399,
          quantity: 1,
          art: expect.objectContaining({ kind: 'notebook' }),
        },
      ],
      subtotal: 1497,
      discount: 0,
      couponCode: null,
      shipping: 0,
      total: 1497,
      status: 'placed',
      statusHistory: [{ status: 'placed', at: expect.any(String) }],
      shippingAddress: SHIPPING_ADDRESS,
      createdAt: expect.any(String),
    });
    const { createdAt, statusHistory } = response.body.order;
    expect(new Date(createdAt).toISOString()).toBe(createdAt);
    expect(statusHistory[0].at).toBe(createdAt);
  });

  it('reduces the stock and empties the cart', async () => {
    const token = await signIn(api, 'customer');

    await placeOrder(api, token, { p01: 2, p04: 3 });

    expect(await stockOf('p01')).toBe(32);
    expect(await stockOf('p04')).toBe(0);
    expect((await withToken(api.request.get('/api/cart'), token)).body.cart).toEqual({
      items: [],
      subtotal: 0,
    });
  });

  it('numbers orders LL-000001, LL-000002, ... across customers', async () => {
    const asha = await signIn(api, 'customer');
    const { token: ravi } = await registerCustomer(api);

    const first = await placeOrder(api, asha, { p18: 1 });
    const second = await placeOrder(api, ravi, { p18: 1 });
    const third = await placeOrder(api, asha, { p21: 1 });

    expect([first, second, third].map((response) => response.body.order.orderNumber)).toEqual([
      'LL-000001',
      'LL-000002',
      'LL-000003',
    ]);
  });

  it('gives unique numbers to orders placed at the same moment', async () => {
    const customers = await Promise.all(
      ['Ravi Kumar', 'Sana Khan', 'Dev Patel', 'Lina Roy'].map((name) =>
        registerCustomer(api, name),
      ),
    );
    await Promise.all(customers.map(({ token }) => setCartItem(api, token, 'p18', 1)));

    const responses = await Promise.all(
      customers.map(({ token }) =>
        withToken(api.request.post('/api/orders'), token).send({
          shippingAddress: SHIPPING_ADDRESS,
        }),
      ),
    );

    const numbers = responses.map((response) => response.body.order.orderNumber).sort();
    expect(numbers).toEqual(['LL-000001', 'LL-000002', 'LL-000003', 'LL-000004']);
  });

  describe('prices', () => {
    it('charges 79 for shipping when the subtotal is below 999', async () => {
      const token = await signIn(api, 'customer');

      const { order } = (await placeOrder(api, token, { p18: 2 })).body;

      expect(order).toMatchObject({ subtotal: 798, discount: 0, shipping: 79, total: 877 });
    });

    it('ships free from 999', async () => {
      const token = await signIn(api, 'customer');

      const { order } = (await placeOrder(api, token, { p15: 1 })).body;

      expect(order).toMatchObject({ subtotal: 999, discount: 0, shipping: 0, total: 999 });
    });

    it('takes 10% off with WELCOME10, rounded to a whole rupee', async () => {
      const token = await signIn(api, 'customer');

      // 549 + 399 = 948; 10% is 94.8, which rounds to 95; 853 is below 999, so shipping is 79.
      const response = await placeOrder(
        api,
        token,
        { p01: 1, p18: 1 },
        { couponCode: 'WELCOME10' },
      );

      expect(response.status).toBe(201);
      expect(response.body.order).toMatchObject({
        subtotal: 948,
        discount: 95,
        couponCode: 'WELCOME10',
        shipping: 79,
        total: 932,
      });
    });

    it('decides free shipping on the subtotal after the discount', async () => {
      const token = await signIn(api, 'customer');

      // 549 * 2 = 1098 would ship free, but 1098 - 110 = 988 does not.
      const { order } = (await placeOrder(api, token, { p01: 2 }, { couponCode: 'WELCOME10' }))
        .body;

      expect(order).toMatchObject({ subtotal: 1098, discount: 110, shipping: 79, total: 1067 });
    });

    it('accepts the coupon in lower case and stores its proper code', async () => {
      const token = await signIn(api, 'customer');

      const { order } = (await placeOrder(api, token, { p12: 1 }, { couponCode: ' welcome10 ' }))
        .body;

      expect(order).toMatchObject({
        subtotal: 1899,
        discount: 190,
        couponCode: 'WELCOME10',
        shipping: 0,
        total: 1709,
      });
    });

    it.each([null, ''])('treats couponCode %o as no coupon', async (couponCode) => {
      const token = await signIn(api, 'customer');

      const { order } = (await placeOrder(api, token, { p12: 1 }, { couponCode })).body;

      expect(order).toMatchObject({ discount: 0, couponCode: null, total: 1899 });
    });

    it('refuses an unknown coupon and changes nothing', async () => {
      const token = await signIn(api, 'customer');

      const response = await placeOrder(api, token, { p01: 2 }, { couponCode: 'FREESTUFF' });

      expectValidationError(response, [
        { field: 'couponCode', message: 'This coupon code is not valid' },
      ]);
      expect(await stockOf('p01')).toBe(34);
      expect(await CartItem.countDocuments()).toBe(1);
      expect(await Order.countDocuments()).toBe(0);
    });

    it('uses the price in the database: nothing in the request can change it', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p12', 1);

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: SHIPPING_ADDRESS,
        items: [{ productId: 'p12', price: 1, quantity: 1 }],
        subtotal: 1,
        total: 1,
        shipping: 0,
        discount: 1898,
      });

      expect(response.body.order).toMatchObject({ subtotal: 1899, discount: 0, total: 1899 });
      expect(response.body.order.items[0].price).toBe(1899);
    });

    it('charges the price of the moment the order is placed, and keeps it afterwards', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p12', 1);
      await Product.updateOne({ _id: 'p12' }, { price: 2000, name: 'Arc Desk Lamp II' });

      const { order } = (
        await withToken(api.request.post('/api/orders'), token).send({
          shippingAddress: SHIPPING_ADDRESS,
        })
      ).body;
      await Product.updateOne({ _id: 'p12' }, { price: 2500 });
      const later = await withToken(api.request.get(`/api/orders/${order.id}`), token);

      expect(order.items[0]).toMatchObject({ name: 'Arc Desk Lamp II', price: 2000 });
      expect(later.body.order.items[0].price).toBe(2000);
      expect(later.body.order.total).toBe(2000);
    });
  });

  describe('shipping address', () => {
    it('is required', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p18', 1);

      const response = await withToken(api.request.post('/api/orders'), token).send({});

      expectValidationError(response, [
        { field: 'shippingAddress', message: 'Shipping address is required' },
      ]);
    });

    it('lists every missing or invalid part', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p18', 1);

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: { fullName: 'A', phone: '98765', city: 'Pune', pincode: '4110011' },
      });

      expectValidationError(response, [
        { field: 'shippingAddress.fullName', message: 'Full name must be at least 2 characters' },
        { field: 'shippingAddress.phone', message: 'Phone must be 10 digits' },
        { field: 'shippingAddress.line1', message: 'Address line 1 is required' },
        { field: 'shippingAddress.state', message: 'State is required' },
        { field: 'shippingAddress.pincode', message: 'Pincode must be 6 digits' },
      ]);
      expect(await Order.countDocuments()).toBe(0);
      expect(await stockOf('p18')).toBe(60);
    });

    it.each([
      ['phone', '98765 43210', 'Phone must be 10 digits'],
      ['phone', '+919876543210', 'Phone must be 10 digits'],
      ['phone', 9876543210, 'Phone must be text'],
      ['pincode', '56000', 'Pincode must be 6 digits'],
      ['pincode', '56000A', 'Pincode must be 6 digits'],
    ])('refuses %s %o', async (field, value, message) => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p18', 1);

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: { ...SHIPPING_ADDRESS, [field]: value },
      });

      expectValidationError(response, [{ field: `shippingAddress.${field}`, message }]);
    });

    it('leaves line2 out of the order when it was not given', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p18', 1);
      const { line2, ...addressWithoutLine2 } = SHIPPING_ADDRESS;

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: addressWithoutLine2,
      });

      expect(line2).toBe('Flat 3B');
      expect(response.status).toBe(201);
      expect(response.body.order.shippingAddress).toEqual(addressWithoutLine2);
    });

    it('stores the address trimmed', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p18', 1);

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: { ...SHIPPING_ADDRESS, city: '  Bengaluru  ' },
      });

      expect(response.body.order.shippingAddress.city).toBe('Bengaluru');
    });
  });

  describe('stock', () => {
    it('refuses an empty cart', async () => {
      const token = await signIn(api, 'customer');

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: SHIPPING_ADDRESS,
      });

      expectValidationError(response, [{ field: 'cart', message: 'Your cart is empty' }]);
    });

    it('answers OUT_OF_STOCK when an item sold out after it was put in the cart', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p01', 2);
      await setCartItem(api, token, 'p04', 3);
      await setCartItem(api, token, 'p17', 2);
      await Product.updateOne({ _id: 'p04' }, { stock: 1 });
      await Product.updateOne({ _id: 'p17' }, { stock: 0 });

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: SHIPPING_ADDRESS,
      });

      expect(response.status).toBe(409);
      expect(response.body.error).toEqual({
        code: 'OUT_OF_STOCK',
        message: 'Some items are no longer in stock',
        details: [
          { field: 'p04', message: 'Only 1 left of Desert Cactus' },
          { field: 'p17', message: 'Walnut Pen Tray is out of stock' },
        ],
      });
    });

    it('leaves stock, cart and orders untouched after OUT_OF_STOCK', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p01', 2);
      await setCartItem(api, token, 'p04', 3);
      await Product.updateOne({ _id: 'p04' }, { stock: 2 });

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: SHIPPING_ADDRESS,
      });

      expect(response.status).toBe(409);
      expect(response.body.error.message).toBe('Only 2 left of Desert Cactus');
      expect(await stockOf('p01')).toBe(34);
      expect(await stockOf('p04')).toBe(2);
      expect(await CartItem.countDocuments()).toBe(2);
      expect(await Order.countDocuments()).toBe(0);
    });

    it('can buy exactly what is left', async () => {
      const token = await signIn(api, 'customer');

      const response = await placeOrder(api, token, { p23: 5 });

      expect(response.status).toBe(201);
      expect(await stockOf('p23')).toBe(0);
    });

    it('skips a product that was deleted while it sat in the cart', async () => {
      const token = await signIn(api, 'customer');
      await setCartItem(api, token, 'p01', 1);
      await setCartItem(api, token, 'p18', 1);
      await Product.deleteOne({ _id: 'p01' });

      const response = await withToken(api.request.post('/api/orders'), token).send({
        shippingAddress: SHIPPING_ADDRESS,
      });

      expect(response.status).toBe(201);
      expect(response.body.order.items.map((item) => item.productId)).toEqual(['p18']);
    });
  });
});

describe('GET /api/orders', () => {
  it('lists only the caller’s orders, newest first', async () => {
    const asha = await signIn(api, 'customer');
    const { token: ravi } = await registerCustomer(api);
    await placeOrder(api, asha, { p18: 1 });
    await placeOrder(api, ravi, { p18: 1 });
    await placeOrder(api, asha, { p21: 1 });

    const response = await withToken(api.request.get('/api/orders'), asha);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ page: 1, limit: 12, total: 2, totalPages: 1 });
    expect(response.body.items.map((order) => order.orderNumber)).toEqual([
      'LL-000003',
      'LL-000001',
    ]);
    expect(response.body.items[0]).not.toHaveProperty('customer');
  });

  it('is an empty list for someone who has not ordered', async () => {
    const support = await signIn(api, 'support');

    const response = await withToken(api.request.get('/api/orders'), support);

    expect(response.body).toEqual({ items: [], page: 1, limit: 12, total: 0, totalPages: 0 });
  });

  it('pages through the orders', async () => {
    const token = await signIn(api, 'customer');
    for (let count = 0; count < 5; count += 1) {
      await placeOrder(api, token, { p18: 1 });
    }

    const pageTwo = await withToken(api.request.get('/api/orders?limit=2&page=2'), token);
    const lastPage = await withToken(api.request.get('/api/orders?limit=2&page=3'), token);

    expect(pageTwo.body).toMatchObject({ page: 2, limit: 2, total: 5, totalPages: 3 });
    expect(pageTwo.body.items.map((order) => order.orderNumber)).toEqual([
      'LL-000003',
      'LL-000002',
    ]);
    expect(lastPage.body.items.map((order) => order.orderNumber)).toEqual(['LL-000001']);
  });

  it('refuses a page size above 50', async () => {
    const token = await signIn(api, 'customer');

    const response = await withToken(api.request.get('/api/orders?limit=100'), token);

    expectValidationError(response, [
      { field: 'limit', message: 'Limit must be between 1 and 50' },
    ]);
  });
});

describe('GET /api/orders/:id', () => {
  it('shows an order to the customer who placed it', async () => {
    const token = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, token, { p18: 1 })).body;

    const response = await withToken(api.request.get(`/api/orders/${order.id}`), token);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ order });
  });

  it.each(['support', 'manager', 'admin'])('shows any order to %s staff', async (role) => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p18: 1 })).body;
    const staff = await signIn(api, role);

    const response = await withToken(api.request.get(`/api/orders/${order.id}`), staff);

    expect(response.status).toBe(200);
    expect(response.body.order.id).toBe(order.id);
  });

  it('answers FORBIDDEN to another customer', async () => {
    const asha = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, asha, { p18: 1 })).body;
    const { token: ravi } = await registerCustomer(api);

    const response = await withToken(api.request.get(`/api/orders/${order.id}`), ravi);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: { code: 'FORBIDDEN', message: 'This order belongs to another customer', details: [] },
    });
  });

  it.each([
    ['an id that no order has', '64b7f0c2a1d3e4f5a6b7c8d9'],
    ['something that is not an id', 'LL-000001'],
  ])('answers NOT_FOUND for %s', async (_, id) => {
    const token = await signIn(api, 'customer');
    await placeOrder(api, token, { p18: 1 });

    const response = await withToken(api.request.get(`/api/orders/${id}`), token);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Order not found', details: [] },
    });
  });
});

describe('POST /api/orders/:id/cancel', () => {
  const cancel = (id, token) => withToken(api.request.post(`/api/orders/${id}/cancel`), token);

  it('cancels a placed order, records it in the history and puts the stock back', async () => {
    const token = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, token, { p01: 2, p04: 3 })).body;
    expect(await stockOf('p01')).toBe(32);
    expect(await stockOf('p04')).toBe(0);

    const response = await cancel(order.id, token);

    expect(response.status).toBe(200);
    expect(response.body.order).toMatchObject({ id: order.id, status: 'cancelled' });
    expect(response.body.order.statusHistory).toEqual([
      { status: 'placed', at: order.createdAt },
      { status: 'cancelled', at: expect.any(String) },
    ]);
    expect(await stockOf('p01')).toBe(34);
    expect(await stockOf('p04')).toBe(3);
  });

  it('can still cancel once the order is packed', async () => {
    const token = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, token, { p01: 2 })).body;
    await Order.updateOne({ _id: order.id }, { status: 'packed' });

    const response = await cancel(order.id, token);

    expect(response.status).toBe(200);
    expect(response.body.order.status).toBe('cancelled');
    expect(await stockOf('p01')).toBe(34);
  });

  it.each(['shipped', 'delivered'])('answers CONFLICT once the order is %s', async (status) => {
    const token = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, token, { p01: 2 })).body;
    await Order.updateOne({ _id: order.id }, { status });

    const response = await cancel(order.id, token);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: `An order that is ${status} cannot become cancelled`,
        details: [],
      },
    });
    expect(await stockOf('p01')).toBe(32);
  });

  it('returns the stock only once when the order is cancelled twice', async () => {
    const token = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, token, { p01: 2 })).body;

    const responses = await Promise.all([cancel(order.id, token), cancel(order.id, token)]);
    const again = await cancel(order.id, token);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(again.status).toBe(409);
    expect(again.body.error.message).toBe('The order is already cancelled');
    expect(await stockOf('p01')).toBe(34);
  });

  it('answers FORBIDDEN to another customer and to staff, and changes nothing', async () => {
    const asha = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, asha, { p01: 2 })).body;
    const { token: ravi } = await registerCustomer(api);
    const admin = await signIn(api, 'admin');

    for (const token of [ravi, admin]) {
      const response = await cancel(order.id, token);

      expect(response.status).toBe(403);
      expect(response.body.error).toEqual({
        code: 'FORBIDDEN',
        message: 'Only the customer who placed this order can cancel it',
        details: [],
      });
    }
    expect((await Order.findById(order.id).lean()).status).toBe('placed');
    expect(await stockOf('p01')).toBe(32);
  });

  it('answers NOT_FOUND for an order that does not exist', async () => {
    const token = await signIn(api, 'customer');

    const response = await cancel('64b7f0c2a1d3e4f5a6b7c8d9', token);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('does not restore stock for a product that was deleted in the meantime', async () => {
    const token = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, token, { p01: 2, p18: 1 })).body;
    await Product.deleteOne({ _id: 'p01' });

    const response = await cancel(order.id, token);

    expect(response.status).toBe(200);
    expect(await Product.findById('p01').lean()).toBeNull();
    expect(await stockOf('p18')).toBe(60);
  });
});
