import { describe, expect, it } from 'vitest';

import { User } from '../src/models/index.js';
import { registerCustomer, signIn, useApi } from './support/api.js';
import { useDatabase } from './support/database.js';

useDatabase();
const api = useApi();

const withToken = (call, token) => call.auth(token, { type: 'bearer' });

function listUsers(token, query = '') {
  return withToken(api.request.get(`/api/admin/users${query}`), token);
}

function setRole(token, userId, role) {
  return withToken(api.request.patch(`/api/admin/users/${userId}/role`), token).send({ role });
}

async function idOf(email) {
  return String((await User.findOne({ email }).lean())._id);
}

describe('who may manage users', () => {
  it('answers UNAUTHENTICATED without a token', async () => {
    const list = await api.request.get('/api/admin/users');
    const change = await api.request
      .patch('/api/admin/users/64b7f0c2a1d3e4f5a6b7c8d9/role')
      .send({ role: 'support' });

    expect([list.status, change.status]).toEqual([401, 401]);
  });

  it.each(['customer', 'support', 'manager'])('answers FORBIDDEN to %s', async (role) => {
    const token = await signIn(api, role);
    const target = await idOf('asha@leafledger.example');

    const list = await listUsers(token);
    const change = await setRole(token, target, 'admin');

    for (const response of [list, change]) {
      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        error: { code: 'FORBIDDEN', message: 'This action needs the admin role', details: [] },
      });
    }
    expect((await User.findById(target).lean()).role).toBe('customer');
  });
});

describe('GET /api/admin/users', () => {
  it('lists users, newest first, without anything about passwords', async () => {
    const admin = await signIn(api, 'admin');
    const { user: ravi } = await registerCustomer(api, 'Ravi Kumar');

    const response = await listUsers(admin);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ page: 1, limit: 12, total: 5, totalPages: 1 });
    expect(response.body.items[0]).toEqual(ravi);
    for (const user of response.body.items) {
      expect(Object.keys(user).sort()).toEqual(['email', 'id', 'name', 'role']);
    }
    expect(response.body.items.map((user) => user.email).sort()).toEqual([
      'admin@leafledger.example',
      'asha@leafledger.example',
      'manager@leafledger.example',
      'ravi.kumar@example.com',
      'support@leafledger.example',
    ]);
  });

  it('filters by role', async () => {
    const admin = await signIn(api, 'admin');
    await registerCustomer(api, 'Ravi Kumar');

    const customers = await listUsers(admin, '?role=customer');
    const managers = await listUsers(admin, '?role=manager');

    expect(customers.body.total).toBe(2);
    expect(customers.body.items.every((user) => user.role === 'customer')).toBe(true);
    expect(managers.body.items.map((user) => user.email)).toEqual(['manager@leafledger.example']);
  });

  it('refuses a role that does not exist', async () => {
    const response = await listUsers(await signIn(api, 'admin'), '?role=owner');

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([
      { field: 'role', message: 'Role must be one of: customer, support, manager, admin' },
    ]);
  });

  it('pages through the list', async () => {
    const admin = await signIn(api, 'admin');

    const first = await listUsers(admin, '?limit=3');
    const second = await listUsers(admin, '?limit=3&page=2');

    expect(first.body).toMatchObject({ page: 1, limit: 3, total: 4, totalPages: 2 });
    expect(first.body.items).toHaveLength(3);
    expect(second.body.items).toHaveLength(1);
    const emails = [...first.body.items, ...second.body.items].map((user) => user.email);
    expect(new Set(emails).size).toBe(4);
  });
});

describe('PATCH /api/admin/users/:id/role', () => {
  it('gives a user another role', async () => {
    const admin = await signIn(api, 'admin');
    const { user } = await registerCustomer(api, 'Ravi Kumar');

    const response = await setRole(admin, user.id, 'support');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user: { ...user, role: 'support' } });
    expect((await User.findById(user.id).lean()).role).toBe('support');
  });

  it('takes effect at once for a token the user already holds', async () => {
    const admin = await signIn(api, 'admin');
    const { token, user } = await registerCustomer(api, 'Ravi Kumar');
    const readStats = () => withToken(api.request.get('/api/admin/stats'), token);
    expect((await readStats()).status).toBe(403);

    await setRole(admin, user.id, 'manager');
    expect((await readStats()).status).toBe(200);

    await setRole(admin, user.id, 'customer');
    expect((await readStats()).status).toBe(403);
  });

  it('can demote staff, another admin included', async () => {
    const admin = await signIn(api, 'admin');
    const { user } = await registerCustomer(api, 'Ravi Kumar');
    await setRole(admin, user.id, 'admin');

    const response = await setRole(admin, user.id, 'customer');

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('customer');
  });

  it('does not let admins change their own role', async () => {
    const admin = await signIn(api, 'admin');
    const ownId = await idOf('admin@leafledger.example');

    for (const id of [ownId, ownId.toUpperCase()]) {
      const response = await setRole(admin, id, 'customer');

      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        error: { code: 'FORBIDDEN', message: 'You cannot change your own role', details: [] },
      });
    }
    expect((await User.findById(ownId).lean()).role).toBe('admin');
  });

  it.each([
    [{}, 'Role is required'],
    [{ role: 'owner' }, 'Role must be one of: customer, support, manager, admin'],
    [{ role: ['admin'] }, 'Role must be one of: customer, support, manager, admin'],
  ])('refuses the body %o', async (body, message) => {
    const admin = await signIn(api, 'admin');
    const target = await idOf('asha@leafledger.example');

    const response = await withToken(
      api.request.patch(`/api/admin/users/${target}/role`),
      admin,
    ).send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([{ field: 'role', message }]);
  });

  it.each(['64b7f0c2a1d3e4f5a6b7c8d9', 'asha'])(
    'answers NOT_FOUND for the unknown user %s',
    async (id) => {
      const response = await setRole(await signIn(api, 'admin'), id, 'support');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: 'NOT_FOUND', message: 'User not found', details: [] },
      });
    },
  );
});
