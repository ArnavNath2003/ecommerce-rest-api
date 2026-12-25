import { validationError } from '../utils/ApiError.js';

/**
 * express.json() reads only bodies sent as application/json and silently skips any
 * other. A JSON body sent without that header (curl -d sends
 * application/x-www-form-urlencoded) would then look empty and be answered with
 * "Email is required" although an email was sent. This says what is really wrong.
 */
export function requireJsonBody(req, res, next) {
  // req.is() is null when the request has no body and false for another type. An empty
  // body (Content-Length: 0, which browsers send for a POST without data) is no body.
  if (req.is('application/json') === false && req.get('content-length') !== '0') {
    next(
      validationError(
        [],
        'Send the body as JSON, with the header "Content-Type: application/json"',
      ),
    );
    return;
  }
  next();
}
