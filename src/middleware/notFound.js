import { notFound } from '../utils/ApiError.js';

/** Runs when no route matched, so even an unknown URL gets the standard error shape. */
export function notFoundHandler(req, res, next) {
  next(notFound(`There is no endpoint ${req.method} ${req.path}`));
}
