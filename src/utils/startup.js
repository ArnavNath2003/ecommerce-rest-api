import { logger } from './logger.js';

/**
 * A reason the process cannot start that the person running it can fix: wrong
 * settings, no database, a port that is taken. It is reported as one clear message.
 */
export class StartupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StartupError';
  }
}

/** Says why start-up failed and ends the process with exit code 1. */
export function exitWithStartupError(error) {
  if (error instanceof StartupError) {
    logger.error(error.message);
  } else {
    // Not an expected cause, so the stack trace is worth printing.
    logger.error('Start-up failed.', error);
  }
  process.exit(1);
}
