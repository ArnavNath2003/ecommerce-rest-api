import { ROLES } from '../config/store.js';
import { readPagination } from './pagination.js';
import { readBody, readQuery } from './reader.js';

/** GET /api/admin/users */
export function validateUserQuery(query) {
  const reader = readQuery(query);
  const filters = {
    role: reader.oneOf('role', ROLES, { optional: true }),
    ...readPagination(reader),
  };
  reader.assertValid();
  return filters;
}

/** PATCH /api/admin/users/:id/role */
export function validateRoleChange(body) {
  const reader = readBody(body);
  const role = reader.oneOf('role', ROLES);
  reader.assertValid();
  return role;
}
