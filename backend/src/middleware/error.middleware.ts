import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/app.error.js';
import { logger } from '../config/logger.js';
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (res.headersSent) return _next(error);
  const parserType = error && typeof error === 'object' && 'type' in error ? error.type : undefined;
  const err =
    error instanceof AppError
      ? error
      : error instanceof ZodError
        ? new AppError(
            'VALIDATION_ERROR',
            error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
            422,
          )
        : parserType === 'entity.parse.failed'
          ? new AppError('INVALID_JSON', 'Request body must be valid JSON', 400)
          : parserType === 'entity.too.large'
            ? new AppError('BODY_TOO_LARGE', 'Request body exceeds 48 KB', 413)
            : new AppError('INTERNAL_ERROR', 'The operation failed. Please try again.', 500);
  if (err.status >= 500)
    logger.error({ requestId: req.requestId, code: err.code }, 'Request failed');
  res.status(err.status).json({
    success: false,
    error: { code: err.code, message: err.message },
    requestId: req.requestId,
  });
};
