import type { RequestHandler } from 'express';
import type { SessionService } from '../services/session.service.js';
export const authenticate =
  (sessions: SessionService, cookieName: string): RequestHandler =>
  async (req, _res, next) => {
    try {
      req.auth = await sessions.authenticate(req.cookies?.[cookieName] as string | undefined);
      next();
    } catch (e) {
      next(e);
    }
  };
