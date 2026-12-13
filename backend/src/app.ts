import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import type { Config } from './config/env.js';
import type { Dependencies } from './config/dependencies.js';
import { requestId } from './middleware/request-id.middleware.js';
import { errorHandler } from './middleware/error.middleware.js';
import { routes } from './routes/index.js';
import { AppError } from './errors/app.error.js';
import { openapi } from './openapi.js';
export function createApp(config: Config, d: Dependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    requestId,
    helmet(),
    cors({
      origin: config.FRONTEND_URL,
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    }),
    express.json({ limit: '48kb' }),
    cookieParser(),
  );
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/', (_req, res) => res.redirect(302, config.FRONTEND_URL));
  app.get('/health', d.controllers.health.live);
  app.get('/ready', d.controllers.health.ready);
  app.get('/openapi.json', (_req, res) => res.json(openapi));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
  app.use('/api/v1', routes(d, config));
  app.use((_req, _res, next) => next(new AppError('NOT_FOUND', 'Endpoint not found', 404)));
  app.use(errorHandler);
  return app;
}
