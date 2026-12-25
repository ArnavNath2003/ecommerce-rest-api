import 'dotenv/config';

import { loadConfig } from './config/env.js';
import { startServer } from './startServer.js';
import { exitWithStartupError } from './utils/startup.js';

/**
 * Entry point of "npm run dev" and "npm start": reads .env, checks the
 * configuration and starts the API against the MongoDB named in MONGODB_URI.
 */
try {
  await startServer(loadConfig(process.env));
} catch (error) {
  exitWithStartupError(error);
}
