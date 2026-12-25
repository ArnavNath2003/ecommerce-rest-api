import { ApiError, internalError, validationError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

function isJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Translates anything that was thrown into an ApiError.
 * - ApiError: already what the client should see.
 * - Errors from Express's own parsing (broken JSON, body too large, bad URL
 *   encoding) carry a 4xx status: they are the client's mistake.
 * - Everything else is a bug or an outage: a 500 that reveals nothing.
 */
function toApiError(error) {
  if (error instanceof ApiError) return error;
  if (error.type === 'entity.parse.failed') {
    // The parser also refuses JSON that is valid but not an object or a list, such as null.
    return validationError(
      [],
      isJson(error.body)
        ? 'The request body must be a JSON object'
        : 'The request body is not valid JSON',
    );
  }
  if (error.type === 'entity.too.large') {
    return validationError([], 'The request body is too large');
  }
  if (error.status >= 400 && error.status < 500) {
    return validationError([], 'The request could not be read');
  }
  return internalError();
}

/**
 * The one place that writes error responses:
 * HTTP status + { error: { code, message, details: [{ field, message }] } }.
 * Express recognises an error handler by its four parameters.
 */
export function errorHandler(error, req, res, next) {
  // Part of a response is already on its way: let Express close the connection.
  if (res.headersSent) {
    next(error);
    return;
  }

  const apiError = toApiError(error);
  if (apiError.status === 500) {
    logger.error(`Unexpected error in ${req.method} ${req.originalUrl}`, error);
  }
  if (apiError.status === 401) {
    res.set('WWW-Authenticate', 'Bearer');
  }

  res.status(apiError.status).json({
    error: {
      code: apiError.code,
      message: apiError.message,
      details: apiError.details,
    },
  });
}
