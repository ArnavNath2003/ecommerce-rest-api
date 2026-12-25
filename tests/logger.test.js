import { afterEach, describe, expect, it, vi } from 'vitest';

import { logger } from '../src/utils/logger.js';

describe('logger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes info, warnings and errors to the matching console method', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('boom');

    logger.info('started');
    logger.warn('careful');
    logger.error('failed');
    logger.error('failed with a cause', failure);

    expect(log.mock.calls).toEqual([['started']]);
    expect(warn.mock.calls).toEqual([['careful']]);
    expect(error.mock.calls).toEqual([['failed'], ['failed with a cause', failure]]);
  });
});
