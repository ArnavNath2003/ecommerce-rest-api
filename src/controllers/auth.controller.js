import * as authService from '../services/auth.service.js';
import { validateLogin, validateRegistration } from '../validation/auth.validation.js';

/** POST /api/auth/register */
export async function register(req, res) {
  const input = validateRegistration(req.body);
  const session = await authService.register(input, req.app.locals.config);
  res.status(201).json(session);
}

/** POST /api/auth/login */
export async function login(req, res) {
  const input = validateLogin(req.body);
  const session = await authService.login(input, req.app.locals.config);
  res.json(session);
}

/** GET /api/auth/me */
export function me(req, res) {
  res.json({ user: req.user });
}
