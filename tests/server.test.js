import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ENTRY_POINT = fileURLToPath(new URL('../src/server.js', import.meta.url));
// A folder without a .env file, so the developer's own settings cannot leak into the test.
const EMPTY_FOLDER = fileURLToPath(new URL('./support/', import.meta.url));

/** Runs "node src/server.js" with exactly the given environment. */
function runServer(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [ENTRY_POINT], {
      cwd: EMPTY_FOLDER,
      env: { PATH: process.env.PATH, ...env },
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (exitCode) => resolve({ exitCode, output }));
  });
}

describe('node src/server.js', () => {
  it('refuses to start without MONGODB_URI and explains why', async () => {
    const { exitCode, output } = await runServer({});

    expect(exitCode).toBe(1);
    expect(output).toContain('Invalid configuration:');
    expect(output).toContain('MONGODB_URI is required');
    expect(output).not.toContain('    at ');
  });

  it('refuses to start in production without JWT_SECRET', async () => {
    const { exitCode, output } = await runServer({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/leaf-and-ledger',
    });

    expect(exitCode).toBe(1);
    expect(output).toContain('JWT_SECRET is required when NODE_ENV is production');
  });
});
