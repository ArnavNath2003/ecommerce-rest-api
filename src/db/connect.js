import mongoose from 'mongoose';

import * as models from '../models/index.js';
import { StartupError } from '../utils/startup.js';

/** Give up after 5 seconds, instead of the default 30, when MongoDB is not reachable. */
const SERVER_SELECTION_TIMEOUT_MS = 5000;

/**
 * Connects Mongoose and waits until MongoDB has built every index the models
 * declare. The unique indexes (email, slug, order number, one cart line per product)
 * are part of how the API stays correct, so no request is served before they exist.
 */
export async function connectDatabase(uri, { timeoutMs = SERVER_SELECTION_TIMEOUT_MS } = {}) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: timeoutMs });
  } catch (error) {
    throw new StartupError(
      `Could not connect to MongoDB: ${error.message}\n` +
        'Check MONGODB_URI, or run "npm run dev:memory", which needs no MongoDB.',
    );
  }
  await Promise.all(Object.values(models).map((model) => model.init()));
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
