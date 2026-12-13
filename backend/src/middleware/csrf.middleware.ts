import type { RequestHandler } from 'express';
import { equal } from '../utils/encryption.js';
import { AppError } from '../errors/app.error.js';
export const csrf =
  (origin: string): RequestHandler =>
  (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (
      req.get('origin') !== origin ||
      !req.auth ||
      !equal(req.get('x-csrf-token') ?? '', req.auth.csrfToken)
    )
      return next(new AppError('CSRF_INVALID', 'Request origin or CSRF token is invalid', 403));
    next();
  };
