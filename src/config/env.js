import { StartupError } from '../utils/startup.js';

const NODE_ENVS = ['development', 'test', 'production'];

/**
 * DEVELOPMENT ONLY. Signs tokens when JWT_SECRET is not set, so the API starts with
 * no setup. It is public (you are reading it), so anyone could forge a token with it:
 * loadConfig refuses to start in production without a real JWT_SECRET.
 */
export const DEVELOPMENT_ONLY_JWT_SECRET = 'development-only-secret-never-use-in-production';

/** DEVELOPMENT ONLY. Local addresses of the Leaf & Ledger frontends. */
const DEVELOPMENT_ONLY_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:8081',
];

const MIN_PRODUCTION_SECRET_LENGTH = 32;
const EXPIRY_PATTERN = /^[1-9]\d*[smhd]$/;

export class ConfigError extends StartupError {
  constructor(problems) {
    super(`Invalid configuration:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

function isOrigin(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
}

/**
 * Reads the configuration from environment variables, applies the defaults and checks
 * every value. All problems are reported together in one ConfigError, so a wrong
 * setup is fixed in one go instead of one restart per mistake.
 */
export function loadConfig(env = process.env) {
  const problems = [];

  const read = (name) => {
    const value = env[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };

  const readInteger = (name, fallback, min, max) => {
    const raw = read(name);
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || value < min || value > max) {
      problems.push(`${name} must be a whole number from ${min} to ${max} (got "${raw}")`);
      return fallback;
    }
    return value;
  };

  const nodeEnv = read('NODE_ENV') ?? 'development';
  if (!NODE_ENVS.includes(nodeEnv)) {
    problems.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')} (got "${nodeEnv}")`);
  }
  const isProduction = nodeEnv === 'production';

  const mongodbUri = read('MONGODB_URI');
  if (!mongodbUri) {
    problems.push(
      'MONGODB_URI is required, for example mongodb://127.0.0.1:27017/leaf-and-ledger ' +
        '(or run "npm run dev:memory", which needs no MongoDB)',
    );
  } else if (!/^mongodb(\+srv)?:\/\//.test(mongodbUri)) {
    problems.push('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }

  const configuredSecret = read('JWT_SECRET');
  if (isProduction) {
    if (!configuredSecret) {
      problems.push('JWT_SECRET is required when NODE_ENV is production');
    } else if (configuredSecret === DEVELOPMENT_ONLY_JWT_SECRET) {
      problems.push('JWT_SECRET must not be the development-only secret');
    } else if (configuredSecret.length < MIN_PRODUCTION_SECRET_LENGTH) {
      problems.push(
        `JWT_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters when NODE_ENV is production`,
      );
    }
  }

  const expiresIn = read('JWT_EXPIRES_IN') ?? '1d';
  if (!EXPIRY_PATTERN.test(expiresIn)) {
    problems.push(
      `JWT_EXPIRES_IN must be a number followed by s, m, h or d, such as 15m or 1d (got "${expiresIn}")`,
    );
  }

  const configuredOrigins = read('CORS_ORIGINS');
  const developmentOrigins = isProduction ? [] : DEVELOPMENT_ONLY_CORS_ORIGINS;
  const corsOrigins =
    configuredOrigins === undefined
      ? developmentOrigins
      : configuredOrigins
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean);
  for (const origin of corsOrigins) {
    if (!isOrigin(origin)) {
      problems.push(
        `CORS_ORIGINS: "${origin}" is not an origin such as https://shop.example.com (scheme and host, no path)`,
      );
    }
  }

  const config = {
    nodeEnv,
    host: read('HOST') ?? '127.0.0.1',
    port: readInteger('PORT', 4000, 1, 65535),
    mongodbUri,
    jwt: {
      secret: configuredSecret ?? DEVELOPMENT_ONLY_JWT_SECRET,
      expiresIn,
      usesDevelopmentSecret: configuredSecret === undefined,
    },
    corsOrigins,
    authRateLimit: {
      max: readInteger('AUTH_RATE_LIMIT_MAX', 20, 1, 100000),
      windowMs: readInteger('AUTH_RATE_LIMIT_WINDOW_MINUTES', 15, 1, 1440) * 60 * 1000,
    },
    bcryptRounds: readInteger('BCRYPT_ROUNDS', 10, isProduction ? 10 : 4, 15),
  };

  if (problems.length > 0) throw new ConfigError(problems);
  return config;
}
