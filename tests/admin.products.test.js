import { afterEach, describe, expect, it, vi } from 'vitest';

import { artKinds } from '../src/config/store.js';
import { Product } from '../src/models/index.js';
import { logger } from '../src/utils/logger.js';
import { placeOrder, signIn, useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

const withToken = (call, token) => call.auth(token, { type: 'bearer' });

const NEW_PRODUCT = {
  name: 'Ceramic Pen Cup',
  category: 'desk',
  price: 349,
  stock: 20,
  shortDescription: 'A small glazed cup for pens and brushes.',
  description: 'A hand-glazed ceramic cup that keeps pens, pencils and brushes within reach.',
  features: ['Glazed inside and out', 'Cork base'],
  specs: { Height: '10 cm', Material: 'Stoneware' },
  tags: ['storage', 'ceramic'],
  art: {
    kind: 'mug',
    colors: {
      bg: '#F1E7DA',
      a: '#C8643C',
      b: '#A64F2C',
      c: '#FFFFFF',
      d: '#DAD3C3',
      e: '#1F4D3A',
    },
  },
};

function createProduct(token, body) {
  return withToken(api.request.post('/api/admin/products'), token).send(body);
}

function updateProduct(token, id, body) {
  return withToken(api.request.put(`/api/admin/products/${id}`), token).send(body);
}

function deleteProduct(token, id) {
  return withToken(api.request.delete(`/api/admin/products/${id}`), token);
}

function expectValidationError(response, details) {
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(response.body.error.details).toEqual(details);
}

describe('who may change products', () => {
  it('answers UNAUTHENTICATED without a token', async () => {
    const responses = await Promise.all([
      api.request.post('/api/admin/products').send(NEW_PRODUCT),
      api.request.put('/api/admin/products/p01').send({ price: 1 }),
      api.request.delete('/api/admin/products/p01'),
    ]);

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401]);
  });

  it.each(['customer', 'support'])(
    'answers FORBIDDEN to %s for create and update',
    async (role) => {
      const token = await signIn(api, role);

      const created = await createProduct(token, NEW_PRODUCT);
      const updated = await updateProduct(token, 'p01', { price: 1 });

      for (const response of [created, updated]) {
        expect(response.status).toBe(403);
        expect(response.body.error.message).toBe('This action needs the manager role or higher');
      }
      expect(await Product.countDocuments()).toBe(24);
      expect((await Product.findById('p01').lean()).price).toBe(549);
    },
  );

  it.each(['customer', 'support', 'manager'])(
    'answers FORBIDDEN to %s for delete',
    async (role) => {
      const response = await deleteProduct(await signIn(api, role), 'p01');

      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        error: { code: 'FORBIDDEN', message: 'This action needs the admin role', details: [] },
      });
      expect(await Product.findById('p01').lean()).not.toBeNull();
    },
  );

  it('lets a manager create and update, and an admin do everything', async () => {
    const manager = await signIn(api, 'manager');
    const admin = await signIn(api, 'admin');

    const created = await createProduct(manager, NEW_PRODUCT);
    const updated = await updateProduct(admin, created.body.product.id, { stock: 5 });
    const deleted = await deleteProduct(admin, created.body.product.id);

    expect([created.status, updated.status, deleted.status]).toEqual([201, 200, 204]);
  });
});

describe('POST /api/admin/products', () => {
  it('creates a product with a slug made from its name', async () => {
    const manager = await signIn(api, 'manager');
    const before = Date.now();

    const response = await createProduct(manager, NEW_PRODUCT);

    expect(response.status).toBe(201);
    expect(response.body.product).toEqual({
      ...NEW_PRODUCT,
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      slug: 'ceramic-pen-cup',
      compareAtPrice: null,
      badge: null,
      rating: 0,
      ratingCount: 0,
      createdAt: expect.any(String),
    });
    expect(Date.parse(response.body.product.createdAt)).toBeGreaterThanOrEqual(before);
  });

  it('makes the product visible in the shop', async () => {
    const manager = await signIn(api, 'manager');
    const { product } = (await createProduct(manager, NEW_PRODUCT)).body;

    const bySlug = await api.request.get('/api/products/ceramic-pen-cup');
    const newest = await api.request.get('/api/products?limit=1');
    const found = await api.request.get('/api/products?search=pen%20cup&limit=1');
    const categories = await api.request.get('/api/categories');

    expect(bySlug.body.product).toEqual(product);
    expect(newest.body.items[0].id).toBe(product.id);
    expect(newest.body.total).toBe(25);
    expect(found.body.items[0].id).toBe(product.id);
    expect(categories.body.items.find((category) => category.slug === 'desk').productCount).toBe(7);
  });

  it('accepts a slug, a compare-at price and a badge', async () => {
    const manager = await signIn(api, 'manager');

    const response = await createProduct(manager, {
      ...NEW_PRODUCT,
      slug: 'pen-cup-ceramic',
      compareAtPrice: 449,
      badge: 'New',
    });

    expect(response.status).toBe(201);
    expect(response.body.product).toMatchObject({
      slug: 'pen-cup-ceramic',
      compareAtPrice: 449,
      badge: 'New',
    });
  });

  it('needs only the required fields and fills the rest with empty values', async () => {
    const manager = await signIn(api, 'manager');
    const { name, category, price, stock, shortDescription, description, art } = NEW_PRODUCT;

    const response = await createProduct(manager, {
      name,
      category,
      price,
      stock,
      shortDescription,
      description,
      art,
    });

    expect(response.status).toBe(201);
    expect(response.body.product).toMatchObject({ features: [], specs: {}, tags: [] });
  });

  it('never lets the client set id, rating, ratingCount or createdAt', async () => {
    const manager = await signIn(api, 'manager');

    const response = await createProduct(manager, {
      ...NEW_PRODUCT,
      id: 'p01',
      _id: 'p01',
      rating: 5,
      ratingCount: 9999,
      createdAt: '2020-01-01T00:00:00.000Z',
    });

    expect(response.status).toBe(201);
    expect(response.body.product.id).not.toBe('p01');
    expect(response.body.product).toMatchObject({ rating: 0, ratingCount: 0 });
    expect(response.body.product.createdAt.startsWith('2020')).toBe(false);
    expect((await Product.findById('p01').lean()).name).toBe('Snake Plant');
  });

  it('lists every missing required field', async () => {
    const response = await createProduct(await signIn(api, 'manager'), {});

    expectValidationError(response, [
      { field: 'name', message: 'Name is required' },
      { field: 'category', message: 'Category is required' },
      { field: 'price', message: 'Price is required' },
      { field: 'stock', message: 'Stock is required' },
      { field: 'shortDescription', message: 'Short description is required' },
      { field: 'description', message: 'Description is required' },
      { field: 'art', message: 'Art is required' },
    ]);
  });

  it('checks every field', async () => {
    const response = await createProduct(await signIn(api, 'manager'), {
      slug: 'Pen Cup',
      name: 'C',
      category: 'kitchen',
      price: 0,
      compareAtPrice: 12.5,
      badge: 'A badge that is far too long',
      stock: -1,
      shortDescription: 'x'.repeat(141),
      description: 42,
      features: 'Glazed',
      specs: { 'a.b': 'c' },
      tags: ['ok', 5],
      art: { kind: 'spaceship', colors: { bg: 'red', a: '#C8643C', b: '#A64F2C', c: '#FFF' } },
    });

    expectValidationError(response, [
      {
        field: 'slug',
        message:
          'Slug can use lower-case letters, digits and single hyphens, such as oak-planter-stand',
      },
      { field: 'name', message: 'Name must be at least 2 characters' },
      {
        field: 'category',
        message: 'Category must be one of: plants, pots-planters, desk, stationery, mugs-bottles',
      },
      { field: 'price', message: 'Price must be between 1 and 1000000' },
      { field: 'compareAtPrice', message: 'Compare-at price must be a whole number' },
      { field: 'badge', message: 'Badge must be at most 20 characters' },
      { field: 'stock', message: 'Stock must be between 0 and 100000' },
      { field: 'shortDescription', message: 'Short description must be at most 140 characters' },
      { field: 'description', message: 'Description must be text' },
      { field: 'features', message: 'Features must be a list' },
      {
        field: 'specs.a.b',
        message: 'Names can use letters, digits, spaces and hyphens, up to 40 characters',
      },
      { field: 'tags[1]', message: 'Each entry must be text of 1 to 30 characters' },
      { field: 'art.kind', message: `Kind must be one of: ${artKinds.join(', ')}` },
      {
        field: 'art.colors.bg',
        message: 'Color "bg" must be a hex value such as #1F4D3A',
      },
      {
        field: 'art.colors.c',
        message: 'Color "c" must be a hex value such as #1F4D3A',
      },
      { field: 'art.colors.d', message: 'Color "d" is required' },
      { field: 'art.colors.e', message: 'Color "e" is required' },
    ]);
    expect(await Product.countDocuments()).toBe(24);
  });

  it('refuses a compare-at price that is not above the price', async () => {
    const response = await createProduct(await signIn(api, 'manager'), {
      ...NEW_PRODUCT,
      compareAtPrice: 349,
    });

    expectValidationError(response, [
      { field: 'compareAtPrice', message: 'Compare-at price must be higher than the price' },
    ]);
  });

  it('answers CONFLICT when the slug is taken, given or made from the name', async () => {
    const manager = await signIn(api, 'manager');

    const given = await createProduct(manager, { ...NEW_PRODUCT, slug: 'snake-plant' });
    const generated = await createProduct(manager, { ...NEW_PRODUCT, name: 'Snake Plant' });

    for (const response of [given, generated]) {
      expect(response.status).toBe(409);
      expect(response.body.error).toEqual({
        code: 'CONFLICT',
        message: 'Another product already uses the slug "snake-plant"',
        details: [{ field: 'slug', message: 'This slug is already in use' }],
      });
    }
    expect(await Product.countDocuments()).toBe(24);
  });

  it('asks for a slug when the name has no letters or digits to make one from', async () => {
    const response = await createProduct(await signIn(api, 'manager'), {
      ...NEW_PRODUCT,
      name: '★★★',
    });

    expectValidationError(response, [
      { field: 'slug', message: 'Slug is required because the name has no letters or digits' },
    ]);
  });

  it('makes a slug from the name when the slug is sent empty', async () => {
    const response = await createProduct(await signIn(api, 'manager'), {
      ...NEW_PRODUCT,
      slug: '',
    });

    expect(response.status).toBe(201);
    expect(response.body.product.slug).toBe('ceramic-pen-cup');
  });
});

describe('PUT /api/admin/products/:id', () => {
  it('changes only the fields that were sent', async () => {
    const manager = await signIn(api, 'manager');
    const before = (await api.request.get('/api/products/snake-plant')).body.product;

    const response = await updateProduct(manager, 'p01', { price: 599, stock: 50 });

    expect(response.status).toBe(200);
    expect(response.body.product).toEqual({ ...before, price: 599, stock: 50 });
    expect((await api.request.get('/api/products/snake-plant')).body.product).toEqual(
      response.body.product,
    );
  });

  it('can change every editable field', async () => {
    const manager = await signIn(api, 'manager');
    const changes = { ...NEW_PRODUCT, slug: 'pen-cup', compareAtPrice: 399, badge: 'New' };

    const response = await updateProduct(manager, 'p17', changes);

    expect(response.status).toBe(200);
    expect(response.body.product).toEqual({
      ...changes,
      id: 'p17',
      rating: 4.3,
      ratingCount: 41,
      createdAt: '2026-10-27T00:00:00.000Z',
    });
  });

  it('removes the compare-at price and the badge with null', async () => {
    const manager = await signIn(api, 'manager');

    const response = await updateProduct(manager, 'p01', { compareAtPrice: null, badge: null });

    expect(response.body.product).toMatchObject({ compareAtPrice: null, badge: null, price: 549 });
  });

  it('empties lists and specs with [] and {}', async () => {
    const manager = await signIn(api, 'manager');

    const response = await updateProduct(manager, 'p01', { features: [], specs: {}, tags: [] });

    expect(response.body.product).toMatchObject({ features: [], specs: {}, tags: [] });
  });

  it('checks the compare-at price against the price it ends up with', async () => {
    const manager = await signIn(api, 'manager');

    // p01 costs 549 and has a compare-at price of 649.
    const priceAbove = await updateProduct(manager, 'p01', { price: 700 });
    const compareBelow = await updateProduct(manager, 'p01', { compareAtPrice: 500 });
    const both = await updateProduct(manager, 'p01', { price: 700, compareAtPrice: 800 });

    for (const response of [priceAbove, compareBelow]) {
      expectValidationError(response, [
        { field: 'compareAtPrice', message: 'Compare-at price must be higher than the price' },
      ]);
    }
    expect(both.status).toBe(200);
    expect(both.body.product).toMatchObject({ price: 700, compareAtPrice: 800 });
  });

  it('ignores id, rating, ratingCount and createdAt', async () => {
    const manager = await signIn(api, 'manager');

    const response = await updateProduct(manager, 'p01', {
      id: 'p99',
      rating: 1,
      ratingCount: 1,
      createdAt: '2020-01-01',
      stock: 7,
    });

    expect(response.body.product).toMatchObject({
      id: 'p01',
      rating: 4.7,
      ratingCount: 212,
      createdAt: '2026-06-12T00:00:00.000Z',
      stock: 7,
    });
  });

  it('refuses a body with nothing to change', async () => {
    const manager = await signIn(api, 'manager');

    const empty = await updateProduct(manager, 'p01', {});
    const onlyUnknown = await updateProduct(manager, 'p01', { rating: 5, colour: 'green' });

    for (const response of [empty, onlyUnknown]) {
      expect(response.status).toBe(400);
      expect(response.body.error).toEqual({
        code: 'VALIDATION_ERROR',
        message: 'Send at least one product field to change',
        details: [],
      });
    }
  });

  it('refuses invalid values, and a required field that is sent empty', async () => {
    const manager = await signIn(api, 'manager');

    const response = await updateProduct(manager, 'p01', {
      name: '',
      price: '599',
      category: null,
      stock: 3.5,
      slug: '',
      art: { kind: 'pot' },
    });

    expectValidationError(response, [
      { field: 'slug', message: 'Slug is required' },
      { field: 'name', message: 'Name is required' },
      { field: 'category', message: 'Category is required' },
      { field: 'price', message: 'Price must be a whole number' },
      { field: 'stock', message: 'Stock must be a whole number' },
      { field: 'art.colors', message: 'Colors is required' },
    ]);
    expect((await Product.findById('p01').lean()).price).toBe(549);
  });

  it('answers CONFLICT when the new slug belongs to another product', async () => {
    const manager = await signIn(api, 'manager');

    const taken = await updateProduct(manager, 'p01', { slug: 'peace-lily' });
    const ownSlug = await updateProduct(manager, 'p01', { slug: 'snake-plant' });

    expect(taken.status).toBe(409);
    expect(taken.body.error.message).toBe('Another product already uses the slug "peace-lily"');
    expect(ownSlug.status).toBe(200);
  });

  it('answers NOT_FOUND for a product that does not exist', async () => {
    const response = await updateProduct(await signIn(api, 'manager'), 'p99', { price: 10 });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Product not found', details: [] },
    });
  });

  it('does not touch the stock when another field is changed during an order', async () => {
    const manager = await signIn(api, 'manager');
    const customer = await signIn(api, 'customer');

    const [, order] = await Promise.all([
      updateProduct(manager, 'p18', { badge: 'New' }),
      placeOrder(api, customer, { p18: 4 }),
    ]);

    expect(order.status).toBe(201);
    const stored = await Product.findById('p18').lean();
    expect(stored.stock).toBe(56);
    expect(stored.badge).toBe('New');
  });
});

describe('DELETE /api/admin/products/:id', () => {
  it('deletes the product and answers 204 with no body', async () => {
    const admin = await signIn(api, 'admin');

    const response = await deleteProduct(admin, 'p06');

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect((await api.request.get('/api/products/peace-lily')).status).toBe(404);
    expect((await api.request.get('/api/products')).body.total).toBe(23);
  });

  it('keeps past orders readable', async () => {
    const customer = await signIn(api, 'customer');
    const { order } = (await placeOrder(api, customer, { p01: 1 })).body;

    await deleteProduct(await signIn(api, 'admin'), 'p01');

    const response = await withToken(api.request.get(`/api/orders/${order.id}`), customer);
    expect(response.status).toBe(200);
    expect(response.body.order.items[0]).toMatchObject({ productId: 'p01', name: 'Snake Plant' });
  });

  it('answers NOT_FOUND the second time', async () => {
    const admin = await signIn(api, 'admin');
    await deleteProduct(admin, 'p06');

    const response = await deleteProduct(admin, 'p06');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});

describe('an unexpected database failure while saving a product', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is an INTERNAL error for create and for update, not a slug conflict', async () => {
    const manager = await signIn(api, 'manager');
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    vi.spyOn(Product, 'create').mockRejectedValueOnce(new Error('connection lost'));
    vi.spyOn(Product.prototype, 'save').mockRejectedValueOnce(new Error('connection lost'));

    const created = await createProduct(manager, NEW_PRODUCT);
    const updated = await updateProduct(manager, 'p01', { price: 599 });

    for (const response of [created, updated]) {
      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('INTERNAL');
    }
    expect(logged).toHaveBeenCalledTimes(2);
  });
});
