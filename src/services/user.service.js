import { User } from '../models/index.js';
import { forbidden, notFound } from '../utils/ApiError.js';
import { isObjectId } from '../utils/ids.js';
import { findPage, mapPage } from '../utils/pagination.js';
import { toUser } from '../utils/serializers.js';

export async function listUsers({ role, page, limit }) {
  const result = await findPage(User, {
    filter: role ? { role } : {},
    sort: { createdAt: -1, _id: -1 },
    page,
    limit,
  });
  return mapPage(result, toUser);
}

/**
 * Gives a user another role. Nobody changes their own role: an admin cannot lock
 * themselves out by mistake, so the shop always keeps at least one admin.
 */
export async function changeUserRole(userId, role, actor) {
  if (!isObjectId(userId)) throw notFound('User not found');
  if (userId.toLowerCase() === actor.id) throw forbidden('You cannot change your own role');

  const user = await User.findByIdAndUpdate(userId, { role }, { returnDocument: 'after' }).lean();
  if (!user) throw notFound('User not found');
  return toUser(user);
}
