import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { User } from '../src/models/index.js';
import { logger } from '../src/utils/logger.js';
import { signToken } from '../src/utils/token.js';
import { registerCustomer, signIn, useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();

const NEW_CUSTOMER = { name: 'Meera Nair', email: 'meera@example.com', password: 'Sample@123' };

function expectValidationError(response, details) {
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(response.body.error.details).toEqual(details);
}

describe('POST /api/auth/register', () => {
  const api = useApi();

  it('creates a customer and returns a token with the user', async () => {
    const response = await api.request.post('/api/auth/register').send(NEW_CUSTOMER);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      token: expect.any(String),
      user: {
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        name: 'Meera Nair',
        email: 'meera@example.com',
        role: 'customer',
      },
    });
  });

  it('puts the user id and the role in the token, which expires after a day', async () => {
    const response = await api.request.post('/api/auth/register').send(NEW_CUSTOMER);

    const payload = jwt.decode(response.body.token);
    expect(payload).toEqual({
      sub: response.body.user.id,
      role: 'customer',
      iat: expect.any(Number),
      exp: expect.any(Number),
    });
    expect(payload.exp - payload.iat).toBe(24 * 60 * 60);
  });

  it('stores a bcrypt hash, never the password, and never returns either', async () => {
    const response = await api.request.post('/api/auth/register').send(NEW_CUSTOMER);

    const stored = await User.findOne({ email: NEW_CUSTOMER.email }).select('+passwordHash').lean();
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$04\$/);
    expect(stored.passwordHash).not.toContain(NEW_CUSTOMER.password);
    expect(JSON.stringify(response.body)).not.toMatch(/password|\$2[aby]\$/i);
  });

  it('ignores a role sent by the client', async () => {
    const response = await api.request
      .post('/api/auth/register')
      .send({ ...NEW_CUSTOMER, role: 'admin' });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('customer');
    expect((await User.findOne({ email: NEW_CUSTOMER.email }).lean()).role).toBe('customer');
  });

  it('trims the name and lower-cases the email', async () => {
    const response = await api.request
      .post('/api/auth/register')
      .send({ ...NEW_CUSTOMER, name: '  Meera Nair ', email: ' Meera@Example.COM ' });

    expect(response.body.user).toMatchObject({ name: 'Meera Nair', email: 'meera@example.com' });
  });

  it('lists every missing field', async () => {
    const response = await api.request.post('/api/auth/register').send({});

    expectValidationError(response, [
      { field: 'name', message: 'Name is required' },
      { field: 'email', message: 'Email is required' },
      { field: 'password', message: 'Password is required' },
    ]);
    expect(response.body.error.message).toBe('Some fields are missing or not valid');
  });

  it.each([
    ['short', 'Ab1'],
    ['letters only', 'abcdefghij'],
    ['digits only', '1234567890'],
  ])('refuses a weak password (%s)', async (_, password) => {
    const response = await api.request
      .post('/api/auth/register')
      .send({ ...NEW_CUSTOMER, password });

    expectValidationError(response, [
      {
        field: 'password',
        message: 'Password must be at least 8 characters and include a letter and a digit',
      },
    ]);
    expect(response.body.error.message).toBe(
      'Password must be at least 8 characters and include a letter and a digit',
    );
  });

  it('refuses an email that is not an address, and values that are not text', async () => {
    const invalidEmail = await api.request
      .post('/api/auth/register')
      .send({ ...NEW_CUSTOMER, email: 'meera.example.com' });
    const notText = await api.request
      .post('/api/auth/register')
      .send({ name: ['Meera'], email: { $ne: null }, password: 12345678 });

    expectValidationError(invalidEmail, [
      { field: 'email', message: 'Enter a valid email address' },
    ]);
    expectValidationError(notText, [
      { field: 'name', message: 'Name must be text' },
      { field: 'email', message: 'Email must be text' },
      { field: 'password', message: 'Password must be text' },
    ]);
  });

  it('answers CONFLICT for an email that is already registered, whatever its letter case', async () => {
    await api.request.post('/api/auth/register').send(NEW_CUSTOMER);

    const response = await api.request
      .post('/api/auth/register')
      .send({ ...NEW_CUSTOMER, email: 'MEERA@example.com' });

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: 'CONFLICT',
      message: 'An account with this email already exists',
      details: [{ field: 'email', message: 'This email is already registered' }],
    });
    expect(await User.countDocuments({ email: 'meera@example.com' })).toBe(1);
  });

  it('lets only one of two simultaneous sign-ups with the same email succeed', async () => {
    const responses = await Promise.all([
      api.request.post('/api/auth/register').send(NEW_CUSTOMER),
      api.request.post('/api/auth/register').send(NEW_CUSTOMER),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await User.countDocuments({ email: NEW_CUSTOMER.email })).toBe(1);
  });
});

describe('an unexpected database failure during sign-up', () => {
  const api = useApi();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is an INTERNAL error that reveals nothing, and is logged', async () => {
    const failure = new Error('connection lost');
    vi.spyOn(User, 'create').mockRejectedValueOnce(failure);
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});

    const response = await api.request.post('/api/auth/register').send(NEW_CUSTOMER);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong on our side. Please try again.',
        details: [],
      },
    });
    expect(logged).toHaveBeenCalledWith('Unexpected error in POST /api/auth/register', failure);
  });
});

describe('POST /api/auth/login', () => {
  const api = useApi();

  it('signs a demo user in', async () => {
    const response = await api.request
      .post('/api/auth/login')
      .send({ email: 'manager@leafledger.example', password: 'Manager@123' });

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({
      id: expect.any(String),
      name: 'Kabir Mehta',
      email: 'manager@leafledger.example',
      role: 'manager',
    });
    expect(jwt.decode(response.body.token)).toMatchObject({
      sub: response.body.user.id,
      role: 'manager',
    });
  });

  it('accepts the email in any letter case', async () => {
    const response = await api.request
      .post('/api/auth/login')
      .send({ email: 'Asha@LeafLedger.example', password: 'Customer@123' });

    expect(response.status).toBe(200);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await api.request
      .post('/api/auth/login')
      .send({ email: 'asha@leafledger.example', password: 'Customer@124' });
    const unknownEmail = await api.request
      .post('/api/auth/login')
      .send({ email: 'nobody@leafledger.example', password: 'Customer@123' });

    for (const response of [wrongPassword, unknownEmail]) {
      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
      expect(response.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect', details: [] },
      });
    }
  });

  it('is exact about the password: no trimming, no case folding', async () => {
    for (const password of [' Customer@123', 'customer@123']) {
      const response = await api.request
        .post('/api/auth/login')
        .send({ email: 'asha@leafledger.example', password });

      expect(response.status).toBe(401);
    }
  });

  it('refuses a request without email or password, and operator objects', async () => {
    const empty = await api.request.post('/api/auth/login').send({});
    const injection = await api.request
      .post('/api/auth/login')
      .send({ email: { $gt: '' }, password: { $gt: '' } });

    expectValidationError(empty, [
      { field: 'email', message: 'Email is required' },
      { field: 'password', message: 'Password is required' },
    ]);
    expectValidationError(injection, [
      { field: 'email', message: 'Email must be text' },
      { field: 'password', message: 'Password must be text' },
    ]);
  });
});

describe('GET /api/auth/me and the Authorization header', () => {
  const api = useApi();

  function getMe(authorization) {
    const call = api.request.get('/api/auth/me');
    return authorization === undefined ? call : call.set('Authorization', authorization);
  }

  function expectUnauthenticated(response, message) {
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toBe('Bearer');
    expect(response.body).toEqual({ error: { code: 'UNAUTHENTICATED', message, details: [] } });
  }

  it('returns the signed-in user', async () => {
    const token = await signIn(api, 'support');

    const response = await getMe(`Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: expect.any(String),
        name: 'Neha Iyer',
        email: 'support@leafledger.example',
        role: 'support',
      },
    });
  });

  it.each([
    ['no header', undefined],
    ['another scheme', 'Basic YXNoYTpDdXN0b21lckAxMjM='],
    ['the word Bearer alone', 'Bearer'],
    ['the token without Bearer', 'abc.def.ghi'],
  ])('asks to sign in when there is %s', async (_, authorization) => {
    expectUnauthenticated(
      await getMe(authorization),
      'Sign in first: send the header "Authorization: Bearer <token>"',
    );
  });

  it('refuses a token that is not a JWT', async () => {
    expectUnauthenticated(await getMe('Bearer not-a-real-token'), 'The access token is not valid.');
  });

  it('refuses a token signed with another secret', async () => {
    const user = await User.findOne({ role: 'admin' }).lean();
    const forged = signToken(user, { secret: 'some-other-secret', expiresIn: '1h' });

    expectUnauthenticated(await getMe(`Bearer ${forged}`), 'The access token is not valid.');
  });

  it('refuses an unsigned token (alg none)', async () => {
    const user = await User.findOne({ role: 'admin' }).lean();
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: String(user._id), role: 'admin' })}.`;

    expectUnauthenticated(await getMe(`Bearer ${unsigned}`), 'The access token is not valid.');
  });

  it('refuses an expired token', async () => {
    const user = await User.findOne({ role: 'customer' }).lean();
    const expired = signToken(user, { secret: api.config.jwt.secret, expiresIn: -60 });

    expectUnauthenticated(
      await getMe(`Bearer ${expired}`),
      'Your session has expired. Sign in again.',
    );
  });

  it('refuses the token of an account that was deleted', async () => {
    const { token, user } = await registerCustomer(api);
    await User.deleteOne({ _id: user.id });

    expectUnauthenticated(
      await getMe(`Bearer ${token}`),
      'This account no longer exists. Sign in again.',
    );
  });

  it('refuses a correctly signed token whose subject is not a user id', async () => {
    const odd = jwt.sign({ role: 'admin' }, api.config.jwt.secret, { subject: 'admin' });

    expectUnauthenticated(
      await getMe(`Bearer ${odd}`),
      'This account no longer exists. Sign in again.',
    );
  });

  it('uses the role stored in the database, not the one inside the token', async () => {
    const { token, user } = await registerCustomer(api);
    const statsWith = () => api.request.get('/api/admin/stats').auth(token, { type: 'bearer' });
    expect((await statsWith()).status).toBe(403);

    await User.updateOne({ _id: user.id }, { role: 'support' });
    expect((await statsWith()).status).toBe(200);
    expect((await getMe(`Bearer ${token}`)).body.user.role).toBe('support');

    await User.updateOne({ _id: user.id }, { role: 'customer' });
    expect((await statsWith()).status).toBe(403);
  });
});

describe('rate limit on register and login', () => {
  const api = useApi({ AUTH_RATE_LIMIT_MAX: '3', AUTH_RATE_LIMIT_WINDOW_MINUTES: '15' });

  it('answers RATE_LIMITED after the allowed number of attempts, counting both routes together', async () => {
    const attempt = () =>
      api.request
        .post('/api/auth/login')
        .send({ email: 'asha@leafledger.example', password: 'wrong-password-1' });

    expect((await attempt()).status).toBe(401);
    expect((await api.request.post('/api/auth/register').send({})).status).toBe(400);
    const lastAllowed = await attempt();
    expect(lastAllowed.status).toBe(401);
    expect(lastAllowed.headers.ratelimit).toContain('r=0');

    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many attempts. Try again in 15 minutes.',
        details: [],
      },
    });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(890);

    const correctPassword = await api.request
      .post('/api/auth/login')
      .send({ email: 'asha@leafledger.example', password: 'Customer@123' });
    expect(correctPassword.status).toBe(429);
  });

  it('does not limit the other routes', async () => {
    for (let call = 0; call < 6; call += 1) {
      expect((await api.request.get('/api/auth/me')).status).toBe(401);
      expect((await api.request.get('/api/health')).status).toBe(200);
    }
  });

  describe('with a window of one minute', () => {
    const shortWindow = useApi({ AUTH_RATE_LIMIT_MAX: '1', AUTH_RATE_LIMIT_WINDOW_MINUTES: '1' });

    it('says when to try again and sends Retry-After in seconds', async () => {
      await shortWindow.request.post('/api/auth/login').send({});

      const blocked = await shortWindow.request.post('/api/auth/login').send({});

      expect(blocked.status).toBe(429);
      expect(blocked.body.error.message).toBe('Too many attempts. Try again in 1 minute.');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(50);
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
    });
  });
});
