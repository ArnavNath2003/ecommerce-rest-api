import { describe, expect, it } from 'vitest';

import { catalogue } from '../src/config/store.js';
import { Product } from '../src/models/index.js';
import { useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

/** Fetches a product list and returns the response body. */
async function list(query = '') {
  const response = await api.request.get(`/api/products${query}`);
  expect(response.status).toBe(200);
  return response.body;
}

const slugsOf = (body) => body.items.map((product) => product.slug);

/** The catalogue, sorted the way the API should sort it (ties keep the id order). */
function expectedSlugs(compare, filter = () => true) {
  return catalogue
    .filter(filter)
    .sort((a, b) => compare(a, b) || a.id.localeCompare(b.id))
    .map((product) => product.slug);
}

function expectValidationError(response, field, message) {
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(response.body.error.details).toEqual([{ field, message }]);
}

describe('GET /api/categories', () => {
  it('lists the five categories with the number of products in each', async () => {
    const response = await api.request.get('/api/categories');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        {
          slug: 'plants',
          name: 'Plants',
          blurb: 'Easy-care greens for desks and shelves.',
          productCount: 6,
        },
        {
          slug: 'pots-planters',
          name: 'Pots & Planters',
          blurb: 'Homes for your plants, in clay, ceramic and wood.',
          productCount: 5,
        },
        {
          slug: 'desk',
          name: 'Desk',
          blurb: 'Lamps, mats and organisers for a tidy workspace.',
          productCount: 6,
        },
        {
          slug: 'stationery',
          name: 'Stationery',
          blurb: 'Notebooks, planners and pens that are nice to use.',
          productCount: 4,
        },
        {
          slug: 'mugs-bottles',
          name: 'Mugs & Bottles',
          blurb: 'For the tea, coffee and water that keep you going.',
          productCount: 3,
        },
      ],
    });
  });

  it('counts products as they are now, and shows an empty category with 0', async () => {
    await Product.deleteMany({ category: 'mugs-bottles' });
    await Product.deleteOne({ slug: 'peace-lily' });

    const response = await api.request.get('/api/categories');

    const counts = Object.fromEntries(
      response.body.items.map((category) => [category.slug, category.productCount]),
    );
    expect(counts).toEqual({
      plants: 5,
      'pots-planters': 5,
      desk: 6,
      stationery: 4,
      'mugs-bottles': 0,
    });
  });
});

describe('GET /api/products', () => {
  describe('paging', () => {
    it('returns the first 12 of 24, newest first, when nothing is asked', async () => {
      const body = await list();

      expect(body).toMatchObject({ page: 1, limit: 12, total: 24, totalPages: 2 });
      expect(slugsOf(body)).toEqual(
        expectedSlugs((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12),
      );
    });

    it('returns the rest on page 2, with no product twice', async () => {
      const first = await list('?page=1');
      const second = await list('?page=2');

      expect(second).toMatchObject({ page: 2, limit: 12, total: 24, totalPages: 2 });
      expect(new Set([...slugsOf(first), ...slugsOf(second)]).size).toBe(24);
    });

    it('honours limit and reports the matching number of pages', async () => {
      const body = await list('?limit=5&page=5');

      expect(body).toMatchObject({ page: 5, limit: 5, total: 24, totalPages: 5 });
      expect(body.items).toHaveLength(4);
    });

    it('returns an empty page past the end', async () => {
      const body = await list('?page=3');

      expect(body).toEqual({ items: [], page: 3, limit: 12, total: 24, totalPages: 2 });
    });

    it('accepts the largest page size, 50', async () => {
      const body = await list('?limit=50');

      expect(body.items).toHaveLength(24);
      expect(body.totalPages).toBe(1);
    });

    it.each([
      ['?limit=51', 'limit', 'Limit must be between 1 and 50'],
      ['?limit=0', 'limit', 'Limit must be between 1 and 50'],
      ['?limit=ten', 'limit', 'Limit must be a whole number'],
      ['?page=0', 'page', 'Page must be between 1 and 100000'],
      ['?page=-1', 'page', 'Page must be between 1 and 100000'],
      ['?page=1.5', 'page', 'Page must be a whole number'],
      ['?page=1&page=2', 'page', 'Page must be given only once'],
    ])('refuses %s', async (query, field, message) => {
      expectValidationError(await api.request.get(`/api/products${query}`), field, message);
    });

    it('keeps a stable order across pages when many products tie', async () => {
      await Product.updateMany({}, { rating: 4.5, ratingCount: 100 });

      const pages = await Promise.all(
        [1, 2, 3, 4].map((page) => list(`?sort=rating&limit=6&page=${page}`)),
      );

      const slugs = pages.flatMap(slugsOf);
      expect(new Set(slugs).size).toBe(24);
      expect(slugs).toEqual(expectedSlugs(() => 0));
    });
  });

  describe('product shape', () => {
    it('returns every field of the catalogue, with createdAt as an ISO date', async () => {
      const body = await list('?limit=50');

      for (const product of body.items) {
        const source = catalogue.find((entry) => entry.id === product.id);
        expect(product).toEqual({
          ...source,
          createdAt: `${source.createdAt}T00:00:00.000Z`,
        });
      }
    });
  });

  describe('filters', () => {
    it('filters by category', async () => {
      const body = await list('?category=stationery');

      expect(body.total).toBe(4);
      expect(body.items.every((product) => product.category === 'stationery')).toBe(true);
    });

    it('refuses an unknown category', async () => {
      expectValidationError(
        await api.request.get('/api/products?category=furniture'),
        'category',
        'Category must be one of: plants, pots-planters, desk, stationery, mugs-bottles',
      );
    });

    it('filters by minimum price, maximum price and both (bounds included)', async () => {
      const atLeast = await list('?minPrice=1299&limit=50');
      const atMost = await list('?maxPrice=299&limit=50');
      const between = await list('?minPrice=399&maxPrice=449&limit=50');

      expect(slugsOf(atLeast).sort()).toEqual([
        'arc-desk-lamp',
        'oak-planter-stand',
        'task-lamp-terracotta',
      ]);
      expect(slugsOf(atMost).sort()).toEqual(['classic-terracotta-pot', 'gel-pen-set-of-3']);
      expect(between.total).toBe(catalogue.filter((p) => p.price >= 399 && p.price <= 449).length);
      expect(between.items.every((p) => p.price >= 399 && p.price <= 449)).toBe(true);
    });

    it.each([
      [
        '?minPrice=500&maxPrice=100',
        'minPrice',
        'Minimum price cannot be higher than the maximum price',
      ],
      ['?minPrice=-5', 'minPrice', 'Minimum price must be 0 or more'],
      ['?maxPrice=cheap', 'maxPrice', 'Maximum price must be a whole number'],
    ])('refuses %s', async (query, field, message) => {
      expectValidationError(await api.request.get(`/api/products${query}`), field, message);
    });

    it('leaves out sold-out products with inStock=true', async () => {
      const all = await list('?category=plants');
      const inStock = await list('?category=plants&inStock=true');
      const notFiltered = await list('?category=plants&inStock=false');

      expect(slugsOf(all)).toContain('peace-lily');
      expect(slugsOf(inStock)).not.toContain('peace-lily');
      expect(inStock.total).toBe(5);
      expect(notFiltered.total).toBe(6);
    });

    it('refuses inStock values other than true and false', async () => {
      expectValidationError(
        await api.request.get('/api/products?inStock=yes'),
        'inStock',
        'In stock must be true or false',
      );
    });

    it('combines filters', async () => {
      const body = await list('?category=desk&maxPrice=900&inStock=true&sort=price-desc');

      expect(body.items.map((product) => [product.slug, product.price])).toEqual([
        ['cork-desk-mat', 899],
        ['bamboo-desk-organiser', 799],
        ['walnut-pen-tray', 649],
      ]);
    });

    it('ignores parameters it does not know', async () => {
      expect((await list('?colour=green')).total).toBe(24);
    });
  });

  describe('sorting', () => {
    it.each([
      ['newest', (a, b) => b.createdAt.localeCompare(a.createdAt)],
      ['price-asc', (a, b) => a.price - b.price],
      ['price-desc', (a, b) => b.price - a.price],
      ['rating', (a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount],
      ['popular', (a, b) => b.ratingCount - a.ratingCount],
    ])('sort=%s', async (sort, compare) => {
      const body = await list(`?sort=${sort}&limit=50`);

      expect(slugsOf(body)).toEqual(expectedSlugs(compare));
    });

    it('sorts inside a filter', async () => {
      const body = await list('?category=plants&sort=price-asc');

      expect(slugsOf(body)).toEqual(
        expectedSlugs(
          (a, b) => a.price - b.price,
          (product) => product.category === 'plants',
        ),
      );
    });

    it('refuses an unknown sort', async () => {
      expectValidationError(
        await api.request.get('/api/products?sort=cheapest'),
        'sort',
        'Sort must be one of: newest, price-asc, price-desc, rating, popular',
      );
    });
  });

  describe('search', () => {
    it('finds products by a word in the name', async () => {
      const body = await list('?search=mug');

      expect(slugsOf(body).sort()).toEqual(['speckled-mug', 'stoneware-mug']);
    });

    it('ignores letter case and matches plural and singular forms', async () => {
      expect(slugsOf(await list('?search=MUGS')).sort()).toEqual(['speckled-mug', 'stoneware-mug']);
    });

    it('puts the best match first: a hit in the name outranks one in the description', async () => {
      const body = await list('?search=lamp&limit=50');

      expect(slugsOf(body).slice(0, 2).sort()).toEqual(['arc-desk-lamp', 'task-lamp-terracotta']);
    });

    it('searches tags too', async () => {
      const body = await list('?search=beginner&limit=50');
      const tagged = catalogue.filter((product) => product.tags.includes('beginner'));

      expect(tagged.length).toBeGreaterThan(0);
      for (const product of tagged) {
        expect(slugsOf(body)).toContain(product.slug);
      }
    });

    it('can be combined with a filter and an explicit sort', async () => {
      const body = await list('?search=desk&category=desk&sort=price-asc&limit=50');

      const prices = body.items.map((product) => product.price);
      expect(body.total).toBeGreaterThan(1);
      expect(body.items.every((product) => product.category === 'desk')).toBe(true);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
    });

    it('returns an empty list when nothing matches', async () => {
      expect(await list('?search=spaceship')).toEqual({
        items: [],
        page: 1,
        limit: 12,
        total: 0,
        totalPages: 0,
      });
    });

    it('treats an empty search as no search', async () => {
      expect((await list('?search=')).total).toBe(24);
    });

    it('refuses a search longer than 80 characters', async () => {
      expectValidationError(
        await api.request.get(`/api/products?search=${'a'.repeat(81)}`),
        'search',
        'Search must be at most 80 characters',
      );
    });
  });
});

describe('GET /api/products/:slug', () => {
  it('returns one product in full', async () => {
    const response = await api.request.get('/api/products/arc-desk-lamp');
    const source = catalogue.find((product) => product.slug === 'arc-desk-lamp');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      product: { ...source, createdAt: `${source.createdAt}T00:00:00.000Z` },
    });
  });

  it('answers NOT_FOUND for a slug that does not exist', async () => {
    const response = await api.request.get('/api/products/flying-carpet');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Product not found', details: [] },
    });
  });
});
