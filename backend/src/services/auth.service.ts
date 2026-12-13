import { createHash, randomUUID } from 'node:crypto';
import type { GoogleGateway } from '../integrations/google/oauth.client.js';
import { OAuthRepository } from '../repositories/oauth.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { SessionRepository } from '../repositories/session.repository.js';
import { ApprovalRepository } from '../repositories/approval.repository.js';
import { TransactionRepository, lockUser } from '../repositories/base.js';
import { Encryption, hash, randomToken } from '../utils/encryption.js';
import { SessionService } from './session.service.js';
import { AppError, conflict } from '../errors/app.error.js';
export class AuthService {
  constructor(
    private oauth: OAuthRepository,
    private users: UserRepository,
    private sessions: SessionRepository,
    private approvals: ApprovalRepository,
    private transactions: TransactionRepository,
    private google: GoogleGateway,
    private encryption: Encryption,
    private session: SessionService,
  ) {}
  async begin() {
    const state = randomToken(),
      binding = randomToken(),
      verifier = randomToken(),
      nonce = randomToken();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const url = this.google.authorize(state, nonce, challenge);
    await this.oauth.state({
      stateHash: hash(state),
      browserBindingHash: hash(binding),
      encryptedPkceVerifier: this.encryption.encrypt(verifier),
      nonce,
      expiresAt: new Date(Date.now() + 600000),
    });
    return { url, binding };
  }
  async callback(code: string, state: string, binding: string) {
    const record = await this.oauth.consume(hash(state), hash(binding));
    if (!record)
      throw new AppError(
        'INVALID_OAUTH_STATE',
        'Authorization expired or browser state is invalid. Connect again.',
        400,
      );
    const identity = await this.google.exchange(
      code,
      this.encryption.decrypt(record.encryptedPkceVerifier),
      record.nonce,
    );
    const user = await this.transactions.run(async (tx) => {
      const user = await this.users.upsert(
        {
          googleSub: identity.googleSub,
          email: identity.email,
          fullName: identity.fullName,
          profilePicture: identity.profilePicture,
        },
        tx,
      );
      await lockUser(tx, user.id);
      if (await this.approvals.sending(user.id, undefined, tx))
        conflict('An email is currently sending. Retry connecting after it finishes.');
      const old = await this.oauth.find(user.id, tx);
      const refresh = identity.refreshToken
        ? this.encryption.encrypt(identity.refreshToken)
        : old?.encryptedRefreshToken;
      if (!refresh)
        throw new AppError('REFRESH_TOKEN_REQUIRED', 'Reconnect and grant offline access', 401);
      await this.approvals.invalidate(user.id, tx);
      await this.oauth.save(
        user.id,
        {
          connectionId: randomUUID(),
          encryptedAccessToken: this.encryption.encrypt(identity.accessToken),
          encryptedRefreshToken: refresh,
          tokenExpiresAt: identity.expiresAt,
          scopes: identity.scopes,
        },
        tx,
      );
      await this.sessions.revokeAll(user.id, tx);
      return user;
    });
    return this.session.create(user.id);
  }
  async disconnect(userId: string) {
    const old = await this.transactions.run(async (tx) => {
      await lockUser(tx, userId);
      if (await this.approvals.sending(userId, undefined, tx))
        conflict('Wait until the active send finishes before disconnecting.');
      const old = await this.oauth.find(userId, tx);
      await this.approvals.invalidate(userId, tx);
      await this.oauth.remove(userId, tx);
      await this.sessions.revokeAll(userId, tx);
      return old;
    });
    if (old)
      await this.google.revoke(
        this.encryption.decrypt(old.encryptedRefreshToken ?? old.encryptedAccessToken),
      );
  }
}
