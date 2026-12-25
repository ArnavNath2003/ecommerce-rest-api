/**
 * Express 4 does not wait for async handlers: when one rejects, the request would
 * hang and the error would never reach the error handler. Every async controller
 * and middleware is wrapped with this, so a thrown or rejected error always goes to
 * next() and is answered by errorHandler.js.
 */
export function asyncHandler(handler) {
  return async function handleAndForwardErrors(req, res, next) {
    try {
      await handler(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}
