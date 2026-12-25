import bcrypt from 'bcryptjs';

import { User } from '../models/index.js';
import { conflict, unauthenticated } from '../utils/ApiError.js';
import { isDuplicateKeyError } from '../utils/mongoErrors.js';
import { toUser } from '../utils/serializers.js';
import { signToken } from '../utils/token.js';

function toSession(user, config) {
  return { token: signToken(user, config.jwt), user: toUser(user) };
}

/** Creates a customer account. The role is fixed here, whatever the client sent. */
export async function register({ name, email, password }, config) {
  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);

  try {
    const user = await User.create({ name, email, passwordHash, role: 'customer' });
    return toSession(user, config);
  } catch (error) {
    // The unique index on email decides, so two simultaneous sign-ups cannot both win.
    if (isDuplicateKeyError(error)) {
      throw conflict('An account with this email already exists', [
        { field: 'email', message: 'This email is already registered' },
      ]);
    }
    throw error;
  }
}

/** The same answer for an unknown email and a wrong password, so neither is revealed. */
export async function login({ email, password }, config) {
  const user = await User.findOne({ email }).select('+passwordHash').lean();
  const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!passwordMatches) throw unauthenticated('Email or password is incorrect');

  return toSession(user, config);
}
