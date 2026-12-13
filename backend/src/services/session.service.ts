import type { Config } from '../config/env.js';
import { SessionRepository } from '../repositories/session.repository.js';
import { randomToken, hash, csrfToken } from '../utils/encryption.js';
import { AppError } from '../errors/app.error.js';
export class SessionService {
  constructor(
    private repo: SessionRepository,
    private config: Config,
  ) {}
  async create(userId: string) {
    const token = randomToken();
    await this.repo.create(
      userId,
      hash(token),
      new Date(Date.now() + this.config.SESSION_EXPIRE_HOURS * 3600000),
    );
    return token;
  }
  async authenticate(token?: string) {
    if (!token) throw new AppError('UNAUTHENTICATED', 'Please connect with Google', 401);
    const session = await this.repo.find(hash(token));
    if (!session)
      throw new AppError('UNAUTHENTICATED', 'Your session expired. Please connect again.', 401);
    return { user: session.user, sessionId: session.id, csrfToken: this.csrf(token) };
  }
  csrf(token: string) {
    return csrfToken(token, this.config.APP_SECRET_KEY);
  }
  logout(token: string) {
    return this.repo.revoke(hash(token));
  }
}
