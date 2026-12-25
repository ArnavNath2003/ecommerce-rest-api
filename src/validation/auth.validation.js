import { readBody } from './reader.js';

/** POST /api/auth/register. A role sent by the client is never read. */
export function validateRegistration(body) {
  const reader = readBody(body);
  const input = {
    name: reader.string('name', { min: 2, max: 60 }),
    email: reader.email('email'),
    password: reader.password('password'),
  };
  reader.assertValid();
  return input;
}

/** POST /api/auth/login. The password rules are not repeated here: it only has to be present. */
export function validateLogin(body) {
  const reader = readBody(body);
  const input = {
    email: reader.email('email'),
    password: reader.string('password', { trim: false, max: 200 }),
  };
  reader.assertValid();
  return input;
}
