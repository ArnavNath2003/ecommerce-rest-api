import { logger } from './logger.js';

const SIGNALS = ['SIGINT', 'SIGTERM'];
const DEFAULT_TIMEOUT_MS = 10000;

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

/**
 * Returns the function that shuts the process down in order: stop accepting
 * connections and let requests in flight finish, then run `cleanup` (close the
 * database), then exit with 0. A second call is ignored, and if anything hangs the
 * process exits with 1 after `timeoutMs` instead of staying half alive.
 */
export function createShutdown({
  server,
  cleanup,
  exit = process.exit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  let started = false;

  return async function shutdown(signal) {
    if (started) return;
    started = true;
    logger.info(`${signal} received: finishing open requests, then closing.`);

    const forceExit = setTimeout(() => {
      logger.error(`Shutdown did not finish within ${timeoutMs} ms. Exiting now.`);
      exit(1);
    }, timeoutMs);
    forceExit.unref();

    try {
      await closeServer(server);
      await cleanup();
      clearTimeout(forceExit);
      logger.info('Server closed.');
      exit(0);
    } catch (error) {
      clearTimeout(forceExit);
      logger.error('Shutdown failed.', error);
      exit(1);
    }
  };
}

/** Runs `shutdown` on Ctrl+C (SIGINT) and on the stop signal hosts send (SIGTERM). */
export function shutdownOnSignals(shutdown) {
  for (const signal of SIGNALS) {
    process.on(signal, () => shutdown(signal));
  }
}
