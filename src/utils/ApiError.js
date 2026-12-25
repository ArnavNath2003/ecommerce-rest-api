/**
 * An error the client is meant to see. errorHandler.js turns it into the response
 * { error: { code, message, details } } with the matching HTTP status; anything
 * that is not an ApiError becomes a 500 with no internal detail.
 */
export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const GENERAL_VALIDATION_MESSAGE = 'Some fields are missing or not valid';

/** details: [{ field, message }]. A single problem doubles as the main message. */
export function validationError(details, message) {
  const fallback = details.length === 1 ? details[0].message : GENERAL_VALIDATION_MESSAGE;
  return new ApiError(400, 'VALIDATION_ERROR', message ?? fallback, details);
}

export function unauthenticated(message) {
  return new ApiError(401, 'UNAUTHENTICATED', message);
}

export function forbidden(message) {
  return new ApiError(403, 'FORBIDDEN', message);
}

export function notFound(message) {
  return new ApiError(404, 'NOT_FOUND', message);
}

export function conflict(message, details) {
  return new ApiError(409, 'CONFLICT', message, details);
}

export function outOfStock(message, details) {
  return new ApiError(409, 'OUT_OF_STOCK', message, details);
}

export function rateLimited(message) {
  return new ApiError(429, 'RATE_LIMITED', message);
}

export function internalError() {
  return new ApiError(500, 'INTERNAL', 'Something went wrong on our side. Please try again.');
}
