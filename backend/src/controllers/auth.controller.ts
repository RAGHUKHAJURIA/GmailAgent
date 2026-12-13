import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Config } from '../config/env.js';
import type { AuthService } from '../services/auth.service.js';
import type { SessionService } from '../services/session.service.js';
import { ok } from '../utils/response.js';
import { AppError } from '../errors/app.error.js';
export class AuthController {
  constructor(
    private auth: AuthService,
    private sessions: SessionService,
    private config: Config,
  ) {}
  private options() {
    return {
      httpOnly: true,
      secure: this.config.SESSION_COOKIE_SECURE,
      sameSite: 'lax' as const,
      path: '/',
    };
  }
  begin = async (_req: Request, res: Response) => {
    const result = await this.auth.begin();
    res.cookie('gmail_oauth_binding', result.binding, { ...this.options(), maxAge: 600000 });
    res.redirect(result.url);
  };
  callback = async (req: Request, res: Response) => {
    try {
      const query = z
        .object({ code: z.string().min(1).max(4096), state: z.string().min(20).max(200) })
        .parse(req.query);
      const binding = z.string().min(20).parse(req.cookies?.gmail_oauth_binding);
      const token = await this.auth.callback(query.code, query.state, binding);
      res.cookie(this.config.SESSION_COOKIE_NAME, token, {
        ...this.options(),
        maxAge: this.config.SESSION_EXPIRE_HOURS * 3600000,
      });
      res.clearCookie('gmail_oauth_binding', this.options());
      res.redirect(this.config.FRONTEND_URL);
    } catch {
      res.clearCookie('gmail_oauth_binding', this.options());
      res.redirect(`${this.config.FRONTEND_URL}/login?error=oauth_failed`);
    }
  };
  me = async (req: Request, res: Response) =>
    ok(res, {
      user: {
        id: req.auth!.user.id,
        email: req.auth!.user.email,
        fullName: req.auth!.user.fullName,
        profilePicture: req.auth!.user.profilePicture,
      },
      csrfToken: req.auth!.csrfToken,
    });
  logout = async (req: Request, res: Response) => {
    await this.sessions.logout(req.cookies[this.config.SESSION_COOKIE_NAME] as string);
    res.clearCookie(this.config.SESSION_COOKIE_NAME, this.options());
    ok(res, { loggedOut: true });
  };
  disconnect = async (req: Request, res: Response) => {
    try {
      await this.auth.disconnect(req.auth!.user.id);
      res.clearCookie(this.config.SESSION_COOKIE_NAME, this.options());
      ok(res, { disconnected: true });
    } catch (error) {
      if (error instanceof AppError && error.code === 'REVOCATION_FAILED')
        res.clearCookie(this.config.SESSION_COOKIE_NAME, this.options());
      throw error;
    }
  };
}
