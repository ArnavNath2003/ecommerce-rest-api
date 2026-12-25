import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './db/connect.js';
import { logger } from './utils/logger.js';
import { createShutdown, shutdownOnSignals } from './utils/shutdown.js';
import { StartupError } from './utils/startup.js';

/** Resolves once the app is listening; rejects with a readable error when it cannot. */
export function listen(app, { host, port }) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host);
    server.once('listening', () => resolve(server));
    server.once('error', (error) => {
      reject(
        error.code === 'EADDRINUSE'
          ? new StartupError(`Port ${port} is already in use. Set PORT to a free port.`)
          : error,
      );
    });
  });
}

/** http://localhost:4000/api for the usual local address, the real host otherwise. */
export function apiUrl({ host, port }) {
  const shownHost = host === '127.0.0.1' ? 'localhost' : host;
  return `http://${shownHost}:${port}/api`;
}

/**
 * Connects to MongoDB, starts the HTTP server and arranges a graceful shutdown.
 * - beforeListen: runs after the database is connected and before the port opens
 *   (the in-memory mode seeds here).
 * - afterClose: runs at shutdown, after the database connection is closed.
 */
export async function startServer(config, { beforeListen, afterClose } = {}) {
  await connectDatabase(config.mongodbUri);
  if (beforeListen) await beforeListen();

  const server = await listen(createApp(config), config);

  shutdownOnSignals(
    createShutdown({
      server,
      async cleanup() {
        await disconnectDatabase();
        if (afterClose) await afterClose();
      },
    }),
  );

  if (config.jwt.usesDevelopmentSecret) {
    logger.warn('JWT_SECRET is not set: tokens are signed with the development-only secret.');
  }
  const address = { host: config.host, port: server.address().port };
  logger.info(`Leaf & Ledger API (${config.nodeEnv}) is listening on ${apiUrl(address)}`);
  return server;
}
