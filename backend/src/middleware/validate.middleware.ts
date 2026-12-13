import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { id } from '../schemas/requests.js';
export const validate =
  (schema: ZodType): RequestHandler =>
  (req, _res, next) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (e) {
      next(e);
    }
  };
export const validateParams: RequestHandler = (req, _res, next) => {
  try {
    for (const value of Object.values(req.params)) id.parse(value);
    next();
  } catch (e) {
    next(e);
  }
};
