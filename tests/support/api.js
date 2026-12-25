import request from 'supertest';
import { afterAll, beforeAll } from 'vitest';

import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { demoUsers } from '../../src/config/store.js';
import { listen } from '../../src/startServer.js';
import { TEST_BCRYPT_ROUNDS } from './database.js';

/** A valid configuration for tests. `env` overrides single environment variables. */
export function testConfig(env = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/not-used-the-tests-connect-themselves',
    BCRYPT_ROUNDS: String(TEST_BCRYPT_ROUNDS),
    AUTH_RATE_LIMIT_MAX: '1000',
    ...env,
  });
}

/**
 * Call at the top of a test file: serves the app on a free local port while the
 * file runs. Returns an object whose `request` is a supertest client for it.
 */
export function useApi(env = {}) {
  const api = { config: testConfig(env) };
  let server;

  beforeAll(async () => {
    server = await listen(createApp(api.config), { host: '127.0.0.1', port: 0 });
    api.request = request(server);
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  return api;
}

export const SHIPPING_ADDRESS = {
  fullName: 'Asha Verma',
  phone: '9876543210',
  line1: '14 Lake View Road',
  line2: 'Flat 3B',
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560001',
};

/** Signs in one of the four demo users ('customer', 'support', 'manager', 'admin'). */
export async function signIn(api, role) {
  const { email, password } = demoUsers.find((user) => user.role === role);
  const response = await api.request.post('/api/auth/login').send({ email, password });
  return response.body.token;
}

/** Registers a new customer and returns { token, user }. */
export async function registerCustomer(api, name = 'Ravi Kumar') {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`;
  const response = await api.request
    .post('/api/auth/register')
    .send({ name, email, password: 'Sample@123' });
  return response.body;
}

export function setCartItem(api, token, productId, quantity) {
  return api.request
    .put(`/api/cart/items/${productId}`)
    .auth(token, { type: 'bearer' })
    .send({ quantity });
}

/** Fills the cart with `items` ({ productId: quantity }) and places an order. */
export async function placeOrder(api, token, items, extra = {}) {
  for (const [productId, quantity] of Object.entries(items)) {
    await setCartItem(api, token, productId, quantity);
  }
  return api.request
    .post('/api/orders')
    .auth(token, { type: 'bearer' })
    .send({ shippingAddress: SHIPPING_ADDRESS, ...extra });
}
