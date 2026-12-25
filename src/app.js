import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';

import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { requireJsonBody } from './middleware/requireJsonBody.js';
import { createApiRouter } from './routes/index.js';

/**
 * Builds the Express app from a validated configuration (see config/env.js).
 * It opens no port and no database connection, so tests can create as many apps,
 * each with its own settings, as they like.
 */
export function createApp(config) {
  const app = express();

  // Controllers and middleware read settings from here, never from process.env.
  app.locals.config = config;

  // Plain key=value query strings only: ?a[b]=c is not turned into an object.
  app.set('query parser', 'simple');

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );
  if (config.nodeEnv === 'development') {
    app.use(morgan('dev'));
  }
  app.use(express.json({ limit: '100kb' }));
  app.use(requireJsonBody);

  app.use('/api', createApiRouter(config));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
