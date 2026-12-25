import { ROLES } from '../config/store.js';
import { forbidden } from '../utils/ApiError.js';
import { hasRole } from '../utils/roles.js';

/**
 * Role guard, used after authenticate. requireRole('manager') lets managers and
 * admins through and answers 403 FORBIDDEN to support staff and customers.
 */
export function requireRole(minimumRole) {
  if (!ROLES.includes(minimumRole)) {
    throw new Error(`requireRole: "${minimumRole}" is not one of ${ROLES.join(', ')}`);
  }
  const isHighestRole = minimumRole === ROLES.at(-1);
  const message = isHighestRole
    ? `This action needs the ${minimumRole} role`
    : `This action needs the ${minimumRole} role or higher`;

  return function roleGuard(req, res, next) {
    next(hasRole(req.user.role, minimumRole) ? undefined : forbidden(message));
  };
}
