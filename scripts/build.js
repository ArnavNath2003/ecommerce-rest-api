import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { logger } from '../src/utils/logger.js';

/**
 * "npm run build". The API runs its JavaScript source directly on Node 20, so there
 * is nothing to compile. This builds the whole Express app (routes, controllers,
 * services, models and the shop data files) without opening a port or a database,
 * so a broken import or a missing data file is found before the server is started.
 */
createApp(loadConfig({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://127.0.0.1:27017/build-check' }));
logger.info('Build check passed: there is no compile step, and every module of the API loads.');
