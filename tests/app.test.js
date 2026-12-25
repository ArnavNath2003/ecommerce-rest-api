import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { store } from '../src/config/store.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requireRole } from '../src/middleware/requireRole.js';
import { listen } from '../src/startServer.js';
import { conflict } from '../src/utils/ApiError.js';
import { asyncHandler } from '../src/utils/asyncHandler.js';
import { logger } from '../src/utils/logger.js';
import { useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();

describe('health and API information', () => {
  const api = useApi();

  it('GET /api/health answers { status: "ok" }', async () => {
    const response = await api.request.get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /api says that this is a demo', async () => {
    const response = await api.request.get('/api');

    expect(response.status).toBe(200);
    expect(response.body.name).toBe('Leaf & Ledger API');
    expect(response.body.notice).toBe(store.demoNotice);
    expect(response.body.notice).toContain('sample data');
  });
});

describe('error responses', () => {
  const api = useApi();

  it.each([
    ['GET', '/api/unknown'],
    ['PATCH', '/api/products'],
    ['GET', '/'],
  ])('%s %s is a NOT_FOUND in the standard shape', async (method, path) => {
    const response = await api.request[method.toLowerCase()](path);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: `There is no endpoint ${method} ${path}`, details: [] },
    });
  });

  it('refuses a body that is not valid JSON', async () => {
    const response = await api.request
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "asha@leafledger.example", ');

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'The request body is not valid JSON',
      details: [],
    });
  });

  it('refuses a body larger than 100 kB', async () => {
    const response = await api.request
      .post('/api/auth/login')
      .send({ email: 'asha@leafledger.example', password: 'x'.repeat(150 * 1024) });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toBe('The request body is too large');
  });

  it('refuses a JSON body that is not an object', async () => {
    const response = await api.request.post('/api/auth/login').send(['asha@leafledger.example']);

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe('The request body must be a JSON object');
  });

  it.each(['null', '"asha@leafledger.example"', '42'])(
    'calls the valid JSON %s a body that is not an object, not broken JSON',
    async (body) => {
      const response = await api.request
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error).toEqual({
        code: 'VALIDATION_ERROR',
        message: 'The request body must be a JSON object',
        details: [],
      });
    },
  );

  it.each([
    ['form data, as curl -d sends without a header', 'application/x-www-form-urlencoded'],
    ['plain text', 'text/plain'],
  ])('says to send JSON when a body arrives as %s', async (_, contentType) => {
    const response = await api.request
      .post('/api/auth/login')
      .set('Content-Type', contentType)
      .send('{"email":"asha@leafledger.example","password":"Customer@123"}');

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Send the body as JSON, with the header "Content-Type: application/json"',
      details: [],
    });
  });

  it('accepts JSON with a charset, and requests with an empty body of any type', async () => {
    const login = await api.request
      .post('/api/auth/login')
      .set('Content-Type', 'application/json; charset=utf-8')
      .send('{"email":"asha@leafledger.example","password":"Customer@123"}');
    const emptyBody = await api.request
      .delete('/api/cart')
      .set('Content-Type', 'text/plain')
      .set('Content-Length', '0')
      .auth(login.body.token, { type: 'bearer' });

    expect(login.status).toBe(200);
    expect(emptyBody.status).toBe(200);
  });

  it('refuses a URL with broken percent-encoding', async () => {
    const response = await api.request.get('/api/products/%E0%A4%A');

    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'The request could not be read',
      details: [],
    });
  });

  it('does not turn ?field[$operator]= into a database operator', async () => {
    const response = await api.request.get('/api/products?category[$ne]=plants&search[$regex]=.*');

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(24);
  });
});

describe('security headers and CORS', () => {
  const api = useApi({ CORS_ORIGINS: 'https://shop.example.com,https://admin.example.com' });

  it('sends the helmet headers and hides Express', async () => {
    const response = await api.request.get('/api/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers).not.toHaveProperty('x-powered-by');
  });

  it('allows an origin from the list', async () => {
    const response = await api.request
      .get('/api/health')
      .set('Origin', 'https://admin.example.com');

    expect(response.headers['access-control-allow-origin']).toBe('https://admin.example.com');
  });

  it('gives no CORS permission to any other origin', async () => {
    const response = await api.request.get('/api/health').set('Origin', 'https://evil.example.net');

    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('answers the preflight request of an allowed origin', async () => {
    const response = await api.request
      .options('/api/cart/items/p01')
      .set('Origin', 'https://shop.example.com')
      .set('Access-Control-Request-Method', 'PUT')
      .set('Access-Control-Request-Headers', 'authorization,content-type');

    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('https://shop.example.com');
    expect(response.headers['access-control-allow-methods']).toContain('PUT');
    expect(response.headers['access-control-allow-headers']).toBe('Content-Type,Authorization');
  });

  it('serves requests that have no Origin header, such as curl or a mobile app', async () => {
    const response = await api.request.get('/api/health');

    expect(response.status).toBe(200);
    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
  });
});

describe('request logging', () => {
  // morgan's "dev" format colours the status, so there are escape codes around it.
  const requestLine = expect.stringMatching(/GET \/api\/health .*200.* ms/);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('in development', () => {
    const api = useApi({ NODE_ENV: 'development' });

    it('writes one line per request', async () => {
      const written = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

      await api.request.get('/api/health');

      await vi.waitFor(() => expect(written).toHaveBeenCalledWith(requestLine));
    });
  });

  describe('outside development', () => {
    const api = useApi({ NODE_ENV: 'test' });

    it('writes nothing', async () => {
      const written = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

      await api.request.get('/api/health');
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(written).not.toHaveBeenCalledWith(requestLine);
    });
  });
});

describe('asyncHandler and errorHandler', () => {
  let server;

  async function serve(path, handler) {
    const app = express();
    app.get(path, handler);
    app.use(errorHandler);
    server = await listen(app, { host: '127.0.0.1', port: 0 });
    return request(server);
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise((resolve) => server.close(resolve));
  });

  it('answers a rejected async handler with INTERNAL and keeps the cause out of the response', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const failure = new Error('connection string mongodb://user:hunter2@db.internal is wrong');
    const client = await serve(
      '/fails',
      asyncHandler(async () => {
        throw failure;
      }),
    );

    const response = await client.get('/fails?debug=1');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong on our side. Please try again.',
        details: [],
      },
    });
    expect(logged).toHaveBeenCalledWith('Unexpected error in GET /fails?debug=1', failure);
  });

  it('also catches an error thrown before the first await', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {});
    const client = await serve(
      '/fails',
      asyncHandler(() => {
        throw new TypeError('not a promise');
      }),
    );

    const response = await client.get('/fails');

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL');
  });

  it('passes an ApiError through with its status, code, message and details', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const client = await serve(
      '/taken',
      asyncHandler(async () => {
        throw conflict('Already there', [{ field: 'slug', message: 'In use' }]);
      }),
    );

    const response = await client.get('/taken');

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'Already there',
        details: [{ field: 'slug', message: 'In use' }],
      },
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it('lets Express end the connection when the response has already started', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {});
    const client = await serve(
      '/half',
      asyncHandler(async (req, res) => {
        res.write('first half');
        throw new Error('failed midway');
      }),
    );

    await expect(client.get('/half')).rejects.toThrow();
  });
});

describe('requireRole', () => {
  it('refuses a role name that does not exist, when the route is defined', () => {
    expect(() => requireRole('owner')).toThrow(
      'requireRole: "owner" is not one of customer, support, manager, admin',
    );
  });
});
