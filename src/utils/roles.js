import { ROLES } from '../config/store.js';

/** True when `role` is `minimumRole` or one above it: admin passes a manager check. */
export function hasRole(role, minimumRole) {
  return ROLES.indexOf(role) >= ROLES.indexOf(minimumRole);
}

/** Support, manager and admin work for the shop; customers do not. */
export function isStaff(role) {
  return hasRole(role, 'support');
}
