import { rateLimit } from 'express-rate-limit';

import { rateLimited } from '../utils/ApiError.js';

/**
 * Slows down password guessing and sign-up floods: each IP address gets `max`
 * requests per window on the routes this is attached to. One limiter instance is
 * shared by register and login, so the two count together. Counts are kept in
 * memory, which suits a single server process.
 */
export function createAuthRateLimiter({ max, windowMs }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Hand the refusal to the central error handler so it has the usual error shape.
    // The library has already set the Retry-After header at this point.
    handler(req, res, next) {
      const secondsLeft = Math.max(1, Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000));
      const minutesLeft = Math.ceil(secondsLeft / 60);
      const wait = minutesLeft === 1 ? '1 minute' : `${minutesLeft} minutes`;
      next(rateLimited(`Too many attempts. Try again in ${wait}.`));
    },
  });
}
