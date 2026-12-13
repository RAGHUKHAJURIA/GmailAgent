import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { authLimit } from '../middleware/rate-limit.middleware.js';
export function authRoutes(c: AuthController, auth: RequestHandler, csrf: RequestHandler) {
  const r = Router();
  r.use(authLimit());
  r.get('/google', c.begin);
  r.get('/google/callback', c.callback);
  r.get('/me', auth, c.me);
  r.post('/logout', auth, csrf, c.logout);
  r.post('/disconnect', auth, csrf, c.disconnect);
  return r;
}
