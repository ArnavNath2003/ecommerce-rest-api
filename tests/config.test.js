import { describe, expect, it } from 'vitest';

import { ConfigError, DEVELOPMENT_ONLY_JWT_SECRET, loadConfig } from '../src/config/env.js';

const MONGODB_URI = 'mongodb://127.0.0.1:27017/leaf-and-ledger';
const STRONG_SECRET = 'a-long-random-value-used-only-inside-this-test-file';

function problemsOf(env) {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error.problems;
  }
  throw new Error('loadConfig accepted a configuration that should be refused');
}

describe('loadConfig', () => {
  it('fills in development defaults when only MONGODB_URI is set', () => {
    const config = loadConfig({ MONGODB_URI });

    expect(config).toEqual({
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 4000,
      mongodbUri: MONGODB_URI,
      jwt: { secret: DEVELOPMENT_ONLY_JWT_SECRET, expiresIn: '1d', usesDevelopmentSecret: true },
      corsOrigins: ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:8081'],
      authRateLimit: { max: 20, windowMs: 15 * 60 * 1000 },
      bcryptRounds: 10,
    });
  });

  it('reads every setting from the environment', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '8080',
      MONGODB_URI: 'mongodb+srv://cluster.example.net/shop',
      JWT_SECRET: STRONG_SECRET,
      JWT_EXPIRES_IN: '12h',
      CORS_ORIGINS: 'https://shop.example.com, https://admin.example.com',
      AUTH_RATE_LIMIT_MAX: '5',
      AUTH_RATE_LIMIT_WINDOW_MINUTES: '1',
      BCRYPT_ROUNDS: '12',
    });

    expect(config).toEqual({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
      mongodbUri: 'mongodb+srv://cluster.example.net/shop',
      jwt: { secret: STRONG_SECRET, expiresIn: '12h', usesDevelopmentSecret: false },
      corsOrigins: ['https://shop.example.com', 'https://admin.example.com'],
      authRateLimit: { max: 5, windowMs: 60 * 1000 },
      bcryptRounds: 12,
    });
  });

  it('treats an empty value as not set, as a line like "JWT_SECRET=" in .env produces', () => {
    const config = loadConfig({ MONGODB_URI, JWT_SECRET: '', PORT: '  ' });

    expect(config.jwt.usesDevelopmentSecret).toBe(true);
    expect(config.port).toBe(4000);
  });

  describe('in production', () => {
    const production = { NODE_ENV: 'production', MONGODB_URI };

    it('refuses to start without JWT_SECRET', () => {
      expect(problemsOf(production)).toEqual([
        'JWT_SECRET is required when NODE_ENV is production',
      ]);
    });

    it('refuses the development-only secret', () => {
      expect(problemsOf({ ...production, JWT_SECRET: DEVELOPMENT_ONLY_JWT_SECRET })).toEqual([
        'JWT_SECRET must not be the development-only secret',
      ]);
    });

    it('refuses a short secret', () => {
      expect(problemsOf({ ...production, JWT_SECRET: 'too-short' })).toEqual([
        'JWT_SECRET must be at least 32 characters when NODE_ENV is production',
      ]);
    });

    it('allows no browser origin until CORS_ORIGINS is set', () => {
      expect(loadConfig({ ...production, JWT_SECRET: STRONG_SECRET }).corsOrigins).toEqual([]);
    });

    it('refuses a bcrypt cost below 10', () => {
      expect(problemsOf({ ...production, JWT_SECRET: STRONG_SECRET, BCRYPT_ROUNDS: '4' })).toEqual([
        'BCRYPT_ROUNDS must be a whole number from 10 to 15 (got "4")',
      ]);
    });
  });

  it('requires MONGODB_URI and says how to run without a database', () => {
    const [problem] = problemsOf({});

    expect(problem).toContain('MONGODB_URI is required');
    expect(problem).toContain('npm run dev:memory');
  });

  it.each([
    [{ MONGODB_URI: 'localhost:27017/shop' }, 'MONGODB_URI must start with mongodb://'],
    [{ NODE_ENV: 'staging' }, 'NODE_ENV must be one of development, test, production'],
    [{ PORT: '70000' }, 'PORT must be a whole number from 1 to 65535 (got "70000")'],
    [{ PORT: '40.5' }, 'PORT must be a whole number from 1 to 65535 (got "40.5")'],
    [{ JWT_EXPIRES_IN: '120' }, 'JWT_EXPIRES_IN must be a number followed by s, m, h or d'],
    [{ JWT_EXPIRES_IN: 'soon' }, 'JWT_EXPIRES_IN must be a number followed by s, m, h or d'],
    [{ CORS_ORIGINS: 'shop.example.com' }, 'CORS_ORIGINS: "shop.example.com" is not an origin'],
    [
      { CORS_ORIGINS: 'https://shop.example.com/cart' },
      'CORS_ORIGINS: "https://shop.example.com/cart" is not an origin',
    ],
    [{ AUTH_RATE_LIMIT_MAX: '0' }, 'AUTH_RATE_LIMIT_MAX must be a whole number from 1 to 100000'],
    [
      { AUTH_RATE_LIMIT_WINDOW_MINUTES: 'ten' },
      'AUTH_RATE_LIMIT_WINDOW_MINUTES must be a whole number from 1 to 1440',
    ],
    [{ BCRYPT_ROUNDS: '20' }, 'BCRYPT_ROUNDS must be a whole number from 4 to 15'],
  ])('refuses %o', (env, expectedProblem) => {
    const problems = problemsOf({ MONGODB_URI, ...env });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(expectedProblem);
  });

  it('reports every problem at once, in a message a person can read', () => {
    let message;
    try {
      loadConfig({ NODE_ENV: 'production', PORT: 'abc' });
    } catch (error) {
      message = error.message;
    }

    expect(message).toBe(
      [
        'Invalid configuration:',
        '  - MONGODB_URI is required, for example mongodb://127.0.0.1:27017/leaf-and-ledger (or run "npm run dev:memory", which needs no MongoDB)',
        '  - JWT_SECRET is required when NODE_ENV is production',
        '  - PORT must be a whole number from 1 to 65535 (got "abc")',
      ].join('\n'),
    );
  });
});
