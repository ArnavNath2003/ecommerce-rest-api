import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterEach, describe, expect, inject, it, vi } from 'vitest';

import { ConfigError } from '../src/config/env.js';
import { connectDatabase } from '../src/db/connect.js';
import { apiUrl, listen, startServer } from '../src/startServer.js';
import { logger } from '../src/utils/logger.js';
import { createShutdown } from '../src/utils/shutdown.js';
import { StartupError, exitWithStartupError } from '../src/utils/startup.js';
import { testConfig } from './support/api.js';

const LOCAL = { host: '127.0.0.1', port: 0 };

function silenceLogger() {
  return {
    info: vi.spyOn(logger, 'info').mockImplementation(() => {}),
    warn: vi.spyOn(logger, 'warn').mockImplementation(() => {}),
    error: vi.spyOn(logger, 'error').mockImplementation(() => {}),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('listen', () => {
  it('resolves with a server that answers requests', async () => {
    const app = express().get('/ping', (req, res) => res.json({ pong: true }));

    const server = await listen(app, LOCAL);
    const response = await request(server).get('/ping');
    await new Promise((resolve) => server.close(resolve));

    expect(response.body).toEqual({ pong: true });
  });

  it('rejects with a readable message when the port is taken', async () => {
    const first = await listen(express(), LOCAL);
    const { port } = first.address();

    const second = listen(express(), { host: '127.0.0.1', port });

    await expect(second).rejects.toBeInstanceOf(StartupError);
    await expect(second).rejects.toThrow(
      `Port ${port} is already in use. Set PORT to a free port.`,
    );
    await new Promise((resolve) => first.close(resolve));
  });

  it('passes other errors on unchanged', async () => {
    // 192.0.2.1 is a documentation address that no machine has, so binding to it fails.
    await expect(listen(express(), { host: '192.0.2.1', port: 0 })).rejects.toMatchObject({
      code: 'EADDRNOTAVAIL',
    });
  });
});

describe('connectDatabase', () => {
  it('explains what to do when MongoDB cannot be reached', async () => {
    // Nothing listens on port 1.
    const attempt = connectDatabase('mongodb://127.0.0.1:1/leaf-and-ledger', { timeoutMs: 300 });

    await expect(attempt).rejects.toBeInstanceOf(StartupError);
    await expect(attempt).rejects.toThrow(/^Could not connect to MongoDB: .*127\.0\.0\.1:1/);
    await expect(attempt).rejects.toThrow('npm run dev:memory');
    await mongoose.disconnect();
  });
});

describe('exitWithStartupError', () => {
  it('prints an expected cause as one message and exits with 1', () => {
    const log = silenceLogger();
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {});

    exitWithStartupError(new StartupError('Port 4000 is already in use.'));
    exitWithStartupError(new ConfigError(['PORT must be a whole number']));

    expect(log.error.mock.calls).toEqual([
      ['Port 4000 is already in use.'],
      ['Invalid configuration:\n  - PORT must be a whole number'],
    ]);
    expect(exit.mock.calls).toEqual([[1], [1]]);
  });

  it('prints anything unexpected with the error itself, so the stack trace is kept', () => {
    const log = silenceLogger();
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {});
    const bug = new TypeError('undefined is not a function');

    exitWithStartupError(bug);

    expect(log.error).toHaveBeenCalledWith('Start-up failed.', bug);
    expect(exit).toHaveBeenCalledWith(1);
  });
});

describe('apiUrl', () => {
  it('shows localhost for the local address and the real host otherwise', () => {
    expect(apiUrl({ host: '127.0.0.1', port: 4000 })).toBe('http://localhost:4000/api');
    expect(apiUrl({ host: '0.0.0.0', port: 8080 })).toBe('http://0.0.0.0:8080/api');
  });
});

describe('createShutdown', () => {
  it('closes the server, then cleans up, then exits with 0', async () => {
    const log = silenceLogger();
    const server = await listen(express(), LOCAL);
    const steps = [];
    const shutdown = createShutdown({
      server,
      cleanup: async () => steps.push(`cleanup (server listening: ${server.listening})`),
      exit: (code) => steps.push(`exit ${code}`),
    });

    await shutdown('SIGTERM');

    expect(steps).toEqual(['cleanup (server listening: false)', 'exit 0']);
    expect(log.info).toHaveBeenCalledWith(
      'SIGTERM received: finishing open requests, then closing.',
    );
  });

  it('lets a request that is in flight finish before it closes', async () => {
    silenceLogger();
    let release;
    const app = express().get('/slow', async (req, res) => {
      await new Promise((resolve) => {
        release = resolve;
      });
      res.json({ done: true });
    });
    const server = await listen(app, LOCAL);
    const exit = vi.fn();
    const shutdown = createShutdown({ server, cleanup: async () => {}, exit });

    const pending = request(server)
      .get('/slow')
      .then((response) => response);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const closing = shutdown('SIGINT');
    release();

    expect((await pending).body).toEqual({ done: true });
    await closing;
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('ignores a second signal while it is already shutting down', async () => {
    silenceLogger();
    const server = await listen(express(), LOCAL);
    const cleanup = vi.fn(async () => {});
    const exit = vi.fn();
    const shutdown = createShutdown({ server, cleanup, exit });

    await Promise.all([shutdown('SIGINT'), shutdown('SIGINT'), shutdown('SIGTERM')]);

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('exits with 1 when cleaning up fails', async () => {
    const log = silenceLogger();
    const server = await listen(express(), LOCAL);
    const failure = new Error('database did not close');
    const exit = vi.fn();
    const shutdown = createShutdown({
      server,
      cleanup: async () => {
        throw failure;
      },
      exit,
    });

    await shutdown('SIGTERM');

    expect(exit).toHaveBeenCalledWith(1);
    expect(log.error).toHaveBeenCalledWith('Shutdown failed.', failure);
  });

  it('exits with 1 when the server cannot be closed', async () => {
    const log = silenceLogger();
    const server = await listen(express(), LOCAL);
    await new Promise((resolve) => server.close(resolve));
    const cleanup = vi.fn();
    const exit = vi.fn();

    await createShutdown({ server, cleanup, exit })('SIGTERM');

    expect(cleanup).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.error).toHaveBeenCalledWith(
      'Shutdown failed.',
      expect.objectContaining({ code: 'ERR_SERVER_NOT_RUNNING' }),
    );
  });

  it('exits with 1 when shutting down takes longer than the time limit', async () => {
    const log = silenceLogger();
    const server = await listen(express(), LOCAL);
    const exit = vi.fn();
    const shutdown = createShutdown({
      server,
      cleanup: () => new Promise(() => {}),
      exit,
      timeoutMs: 30,
    });

    shutdown('SIGTERM');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(log.error).toHaveBeenCalledWith('Shutdown did not finish within 30 ms. Exiting now.');
  });
});

describe('startServer', () => {
  /** Captures the signal handlers instead of installing them on the test process. */
  function captureSignalHandlers() {
    const handlers = new Map();
    vi.spyOn(process, 'on').mockImplementation((signal, handler) => {
      handlers.set(signal, handler);
      return process;
    });
    return handlers;
  }

  it('connects, runs beforeListen, serves requests and shuts down cleanly on SIGTERM', async () => {
    const log = silenceLogger();
    const signalHandlers = captureSignalHandlers();
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {});
    const config = { ...testConfig(), mongodbUri: inject('mongodbUri'), port: 0 };
    const steps = [];

    const server = await startServer(config, {
      beforeListen: async () =>
        steps.push(`beforeListen (database: ${mongoose.connection.readyState})`),
      afterClose: async () =>
        steps.push(`afterClose (database: ${mongoose.connection.readyState})`),
    });
    const health = await request(server).get('/api/health');
    const categories = await request(server).get('/api/categories');

    expect(health.body).toEqual({ status: 'ok' });
    expect(categories.status).toBe(200);
    expect([...signalHandlers.keys()]).toEqual(['SIGINT', 'SIGTERM']);
    expect(log.warn).toHaveBeenCalledWith(
      'JWT_SECRET is not set: tokens are signed with the development-only secret.',
    );
    expect(log.info).toHaveBeenCalledWith(
      `Leaf & Ledger API (test) is listening on http://localhost:${server.address().port}/api`,
    );

    await signalHandlers.get('SIGTERM')();

    expect(server.listening).toBe(false);
    expect(steps).toEqual(['beforeListen (database: 1)', 'afterClose (database: 0)']);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('needs no hooks, and does not warn when JWT_SECRET is set', async () => {
    const log = silenceLogger();
    const signalHandlers = captureSignalHandlers();
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {});
    const config = {
      ...testConfig({ JWT_SECRET: 'a-secret-that-exists-only-in-this-test' }),
      mongodbUri: inject('mongodbUri'),
      port: 0,
    };

    const server = await startServer(config);
    await signalHandlers.get('SIGINT')();

    expect(log.warn).not.toHaveBeenCalled();
    expect(server.listening).toBe(false);
    expect(mongoose.connection.readyState).toBe(0);
    expect(exit).toHaveBeenCalledWith(0);
  });
});
