import { Router } from 'express';

import * as authController from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { createAuthRateLimiter } from '../middleware/authRateLimiter.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createAuthRouter(config) {
  const router = Router();
  const limitAttempts = createAuthRateLimiter(config.authRateLimit);

  router.post('/register', limitAttempts, asyncHandler(authController.register));
  router.post('/login', limitAttempts, asyncHandler(authController.login));
  router.get('/me', authenticate, authController.me);

  return router;
}
