import { rateLimit } from 'express-rate-limit';
export const userLimit = (limit: number) =>
  rateLimit({
    windowMs: 60000,
    limit,
    keyGenerator: (req) => req.auth!.user.id,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a minute.' },
        requestId: req.requestId,
      }),
  });
export const authLimit = () =>
  rateLimit({
    windowMs: 60000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts' },
        requestId: req.requestId,
      }),
  });
