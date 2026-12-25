import 'dotenv/config';

import { loadConfig } from '../src/config/env.js';
import { demoUsers } from '../src/config/store.js';
import { connectDatabase, disconnectDatabase } from '../src/db/connect.js';
import { seedDatabase } from '../src/db/seed.js';
import { logger } from '../src/utils/logger.js';
import { StartupError, exitWithStartupError } from '../src/utils/startup.js';

/**
 * "npm run seed": loads the sample catalogue and the demo users into the MongoDB
 * named in MONGODB_URI. It refuses to run in production, because the demo accounts
 * (an admin among them) have passwords that are public.
 */
try {
  const config = loadConfig(process.env);
  if (config.nodeEnv === 'production') {
    throw new StartupError(
      'The seed creates demo accounts with public passwords, so it does not run when NODE_ENV is production.',
    );
  }

  await connectDatabase(config.mongodbUri);
  const seeded = await seedDatabase(config);
  await disconnectDatabase();

  logger.info(`Loaded ${seeded.products} sample products and ${seeded.users} demo users.`);
  logger.info(
    `Demo sign-ins (demo-only passwords): ${demoUsers.map((user) => user.email).join(', ')}`,
  );
} catch (error) {
  exitWithStartupError(error);
}
