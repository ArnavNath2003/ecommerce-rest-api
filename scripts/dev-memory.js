import 'dotenv/config';

import { loadConfig } from '../src/config/env.js';
import { demoUsers, store } from '../src/config/store.js';
import { seedDatabase } from '../src/db/seed.js';
import { apiUrl, startServer } from '../src/startServer.js';
import { logger } from '../src/utils/logger.js';
import { exitWithStartupError } from '../src/utils/startup.js';
import { startMemoryDatabase } from './memoryDatabase.js';

const DATABASE_NAME = 'leaf-and-ledger';

function demoSignIns() {
  const width = (key) => Math.max(...demoUsers.map((user) => user[key].length));
  return demoUsers
    .map(
      ({ role, email, password }) =>
        `  ${role.padEnd(width('role'))}  ${email.padEnd(width('email'))}  ${password}`,
    )
    .join('\n');
}

/**
 * "npm run dev:memory": the whole API with nothing to install. Starts a temporary
 * MongoDB, loads the sample data, starts the server and prints the demo sign-ins.
 * Everything is gone again when the process stops.
 */
logger.info('Starting a temporary MongoDB...');
const database = await startMemoryDatabase(DATABASE_NAME);

try {
  const config = loadConfig({ ...process.env, MONGODB_URI: database.uri });
  let seeded;

  await startServer(config, {
    beforeListen: async () => {
      seeded = await seedDatabase(config);
    },
    afterClose: database.stop,
  });

  logger.info(
    [
      '',
      store.demoNotice,
      `Loaded ${seeded.products} sample products and ${seeded.users} demo users. All data is deleted when this process stops.`,
      '',
      `  API      ${apiUrl(config)}`,
      `  MongoDB  ${database.uri}`,
      '',
      'Demo sign-ins (demo-only passwords):',
      demoSignIns(),
      '',
      `Try:  curl "${apiUrl(config)}/products?limit=3"`,
      'Stop with Ctrl+C.',
    ].join('\n'),
  );
} catch (error) {
  await database.stop();
  exitWithStartupError(error);
}
