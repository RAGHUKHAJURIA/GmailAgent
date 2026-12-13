import { OAuthRepository } from '../repositories/oauth.repository.js';
import { ApprovalRepository } from '../repositories/approval.repository.js';
import { TransactionRepository, lockUser } from '../repositories/base.js';
import type { GoogleGateway } from '../integrations/google/oauth.client.js';
import { Encryption } from '../utils/encryption.js';
import { AppError } from '../errors/app.error.js';
export class CredentialService {
  private refreshing = new Map<string, Promise<string>>();
  constructor(
    private oauth: OAuthRepository,
    private approvals: ApprovalRepository,
    private transactions: TransactionRepository,
    private google: GoogleGateway,
    private encryption: Encryption,
  ) {}
  async access(userId: string, scope: 'readonly' | 'send', expectedConnection?: string) {
    const token = await this.oauth.find(userId);
    if (!token || (expectedConnection && expectedConnection !== token.connectionId))
      throw new AppError('RECONNECT_REQUIRED', 'Gmail connection changed or was disconnected', 401);
    if (!token.scopes.includes(`https://www.googleapis.com/auth/gmail.${scope}`))
      throw new AppError('MISSING_SCOPES', 'Required Gmail permission is missing', 403);
    if (token.tokenExpiresAt.getTime() > Date.now() + 60000)
      return this.encryption.decrypt(token.encryptedAccessToken);
    let pending = this.refreshing.get(userId);
    if (!pending) {
      pending = (async () => {
        try {
          if (!token.encryptedRefreshToken)
            throw new AppError('RECONNECT_REQUIRED', 'Connect Google again', 401);
          const result = await this.google.refresh(
            this.encryption.decrypt(token.encryptedRefreshToken),
          );
          const updated = await this.oauth.refresh(userId, token.connectionId, {
            encryptedAccessToken: this.encryption.encrypt(result.accessToken),
            tokenExpiresAt: result.expiresAt,
            ...(result.refreshToken
              ? { encryptedRefreshToken: this.encryption.encrypt(result.refreshToken) }
              : {}),
          });
          if (!updated.count)
            throw new AppError('RECONNECT_REQUIRED', 'Gmail connection changed', 401);
          return result.accessToken;
        } catch (error) {
          if (error instanceof AppError && error.code === 'RECONNECT_REQUIRED')
            await this.transactions.run(async (tx) => {
              await lockUser(tx, userId);
              const current = await this.oauth.find(userId, tx);
              if (current?.connectionId === token.connectionId) {
                await this.approvals.invalidate(userId, tx);
                await this.oauth.remove(userId, tx);
              }
            });
          throw error;
        } finally {
          this.refreshing.delete(userId);
        }
      })();
      this.refreshing.set(userId, pending);
    }
    return pending;
  }
}
