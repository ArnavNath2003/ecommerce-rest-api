import { User } from '../models/index.js';
import { unauthenticated } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isObjectId } from '../utils/ids.js';
import { toUser } from '../utils/serializers.js';
import { verifyToken } from '../utils/token.js';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

/**
 * Requires "Authorization: Bearer <JWT>" and puts the signed-in user on req.user.
 *
 * The token names the user; the user's name and role are then read from the
 * database on every request. A role change therefore applies at once, and a token
 * for an account that no longer exists stops working, without waiting for expiry.
 */
export const authenticate = asyncHandler(async (req, res, next) => {
  const [, token] = BEARER_PATTERN.exec(req.get('authorization') ?? '') ?? [];
  if (!token) {
    throw unauthenticated('Sign in first: send the header "Authorization: Bearer <token>"');
  }

  const payload = verifyToken(token, req.app.locals.config.jwt);
  const user = isObjectId(payload.sub) ? await User.findById(payload.sub).lean() : null;
  if (!user) throw unauthenticated('This account no longer exists. Sign in again.');

  req.user = toUser(user);
  next();
});
