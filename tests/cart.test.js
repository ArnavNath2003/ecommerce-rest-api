import { describe, expect, it } from 'vitest';

import { catalogue } from '../src/config/store.js';
import { CartItem, Product } from '../src/models/index.js';
import { registerCustomer, setCartItem, signIn, useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

const product = (id) => catalogue.find((entry) => entry.id === id);

function getCart(token) {
  return api.request.get('/api/cart').auth(token, { type: 'bearer' });
}

/** [[productId, quantity], ...] in cart order. */
const linesOf = (response) =>
  response.body.cart.items.map((item) => [item.product.id, item.quantity]);

describe('the cart needs a signed-in user', () => {
  it.each([
    ['get', '/api/cart'],
    ['put', '/api/cart/items/p01'],
    ['delete', '/api/cart'],
  ])('%s %s answers UNAUTHENTICATED without a token', async (method, path) => {
    const response = await api.request[method](path).send({ quantity: 1 });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('GET /api/cart', () => {
  it('is empty for a new user', async () => {
    const token = await signIn(api, 'customer');

    const response = await getCart(token);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ cart: { items: [], subtotal: 0 } });
  });

  it('returns each item with the full product and the subtotal', async () => {
    const token = await signIn(api, 'customer');
    await setCartItem(api, token, 'p01', 2);
    await setCartItem(api, token, 'p18', 3);

    const response = await getCart(token);

    expect(response.body.cart).toEqual({
      items: [
        { product: { ...product('p01'), createdAt: '2026-06-12T00:00:00.000Z' }, quantity: 2 },
        { product: { ...product('p18'), createdAt: '2026-03-25T00:00:00.000Z' }, quantity: 3 },
      ],
      subtotal: 549 * 2 + 399 * 3,
    });
  });

  it('belongs to one user: another user sees their own cart', async () => {
    const asha = await signIn(api, 'customer');
    const { token: ravi } = await registerCustomer(api);
    await setCartItem(api, asha, 'p01', 1);
    await setCartItem(api, ravi, 'p22', 4);

    expect(linesOf(await getCart(asha))).toEqual([['p01', 1]]);
    expect(linesOf(await getCart(ravi))).toEqual([['p22', 4]]);
  });

  it('uses the price of the product as it is now', async () => {
    const token = await signIn(api, 'customer');
    await setCartItem(api, token, 'p01', 2);
    await Product.updateOne({ _id: 'p01' }, { price: 600 });

    expect((await getCart(token)).body.cart.subtotal).toBe(1200);
  });
});

describe('PUT /api/cart/items/:productId', () => {
  it('adds a product and returns the cart', async () => {
    const token = await signIn(api, 'customer');

    const response = await setCartItem(api, token, 'p05', 2);

    expect(response.status).toBe(200);
    expect(linesOf(response)).toEqual([['p05', 2]]);
    expect(response.body.cart.subtotal).toBe(958);
  });

  it('sets the quantity instead of adding to it', async () => {
    const token = await signIn(api, 'customer');
    await setCartItem(api, token, 'p05', 2);
    await setCartItem(api, token, 'p05', 2);

    const response = await setCartItem(api, token, 'p05', 5);

    expect(linesOf(response)).toEqual([['p05', 5]]);
  });

  it('keeps items in the order they were added, also after a quantity change', async () => {
    const token = await signIn(api, 'customer');
    await setCartItem(api, token, 'p18', 1);
    await setCartItem(api, token, 'p01', 1);
    await setCartItem(api, token, 'p24', 1);

    const response = await setCartItem(api, token, 'p18', 4);

    expect(linesOf(response)).toEqual([
      ['p18', 4],
      ['p01', 1],
      ['p24', 1],
    ]);
  });

  it('removes the item with quantity 0', async () => {
    const token = await signIn(api, 'customer');
    await setCartItem(api, token, 'p01', 1);
    await setCartItem(api, token, 'p18', 1);

    const response = await setCartItem(api, token, 'p01', 0);

    expect(response.status).toBe(200);
    expect(linesOf(response)).toEqual([['p18', 1]]);
  });

  it('accepts quantity 0 for a product that is not in the cart', async () => {
    const token = await signIn(api, 'customer');

    const response = await setCartItem(api, token, 'p01', 0);

    expect(response.status).toBe(200);
    expect(response.body.cart.items).toEqual([]);
  });

  it('accepts the maximum of 10 per item', async () => {
    const token = await signIn(api, 'customer');

    expect(linesOf(await setCartItem(api, token, 'p18', 10))).toEqual([['p18', 10]]);
  });

  it.each([
    [11, 'Quantity must be between 0 and 10'],
    [-1, 'Quantity must be between 0 and 10'],
    [1.5, 'Quantity must be a whole number'],
    ['2', 'Quantity must be a whole number'],
    [null, 'Quantity is required'],
    [undefined, 'Quantity is required'],
  ])('refuses quantity %o', async (quantity, message) => {
    const token = await signIn(api, 'customer');

    const response = await setCartItem(api, token, 'p18', quantity);

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message,
      details: [{ field: 'quantity', message }],
    });
    expect(await CartItem.countDocuments()).toBe(0);
  });

  it('answers NOT_FOUND for a product that does not exist', async () => {
    const token = await signIn(api, 'customer');

    const response = await setCartItem(api, token, 'p99', 1);

    expect(response.status).toBe(404);
    expect(response.body.error).toEqual({
      code: 'NOT_FOUND',
      message: 'Product not found',
      details: [],
    });
  });

  it('answers OUT_OF_STOCK for a sold-out product', async () => {
    const token = await signIn(api, 'customer');

    const response = await setCartItem(api, token, 'p06', 1);

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: 'OUT_OF_STOCK',
      message: 'Peace Lily is out of stock',
      details: [{ field: 'quantity', message: 'Peace Lily is out of stock' }],
    });
  });

  it('never accepts more than the stock, and accepts exactly the stock', async () => {
    const token = await signIn(api, 'customer');

    const tooMany = await setCartItem(api, token, 'p04', 4);
    const allOfIt = await setCartItem(api, token, 'p04', 3);

    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('OUT_OF_STOCK');
    expect(tooMany.body.error.message).toBe('Only 3 left of Desert Cactus');
    expect(linesOf(allOfIt)).toEqual([['p04', 3]]);
  });

  it('does not reduce the stock: only an order does', async () => {
    const token = await signIn(api, 'customer');

    await setCartItem(api, token, 'p04', 3);

    expect((await Product.findById('p04').lean()).stock).toBe(3);
  });

  it('keeps one line per product when the same request arrives five times at once', async () => {
    const token = await signIn(api, 'customer');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => setCartItem(api, token, 'p01', 2)),
    );

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200]);
    expect(linesOf(await getCart(token))).toEqual([['p01', 2]]);
    expect(await CartItem.countDocuments()).toBe(1);
  });
});

describe('DELETE /api/cart', () => {
  it('empties the cart of the caller only', async () => {
    const asha = await signIn(api, 'customer');
    const { token: ravi } = await registerCustomer(api);
    await setCartItem(api, asha, 'p01', 1);
    await setCartItem(api, asha, 'p18', 2);
    await setCartItem(api, ravi, 'p22', 1);

    const response = await api.request.delete('/api/cart').auth(asha, { type: 'bearer' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ cart: { items: [], subtotal: 0 } });
    expect((await getCart(asha)).body.cart.items).toEqual([]);
    expect(linesOf(await getCart(ravi))).toEqual([['p22', 1]]);
  });
});

describe('a product that is deleted', () => {
  it('disappears from the carts it was in', async () => {
    const customer = await signIn(api, 'customer');
    const admin = await signIn(api, 'admin');
    await setCartItem(api, customer, 'p01', 1);
    await setCartItem(api, customer, 'p18', 2);

    await api.request.delete('/api/admin/products/p01').auth(admin, { type: 'bearer' });

    const response = await getCart(customer);
    expect(linesOf(response)).toEqual([['p18', 2]]);
    expect(response.body.cart.subtotal).toBe(798);
    expect(await CartItem.countDocuments({ product: 'p01' })).toBe(0);
  });

  it('is left out even if its cart line is still stored', async () => {
    const customer = await signIn(api, 'customer');
    await setCartItem(api, customer, 'p01', 1);
    await setCartItem(api, customer, 'p18', 2);
    await Product.deleteOne({ _id: 'p01' });

    expect(linesOf(await getCart(customer))).toEqual([['p18', 2]]);
  });
});
