import jwt from 'jsonwebtoken';

import { unauthenticated } from './ApiError.js';

const ALGORITHM = 'HS256';

/** The payload carries the user id (sub) and the role, plus the times jsonwebtoken adds. */
export function signToken(user, { secret, expiresIn }) {
  return jwt.sign({ role: user.role }, secret, {
    subject: String(user._id),
    expiresIn,
    algorithm: ALGORITHM,
  });
}

/** Returns the payload, or throws UNAUTHENTICATED for a bad, forged or expired token. */
export function verifyToken(token, { secret }) {
  try {
    return jwt.verify(token, secret, { algorithms: [ALGORITHM] });
  } catch (error) {
    const expired = error.name === 'TokenExpiredError';
    throw unauthenticated(
      expired ? 'Your session has expired. Sign in again.' : 'The access token is not valid.',
    );
  }
}
