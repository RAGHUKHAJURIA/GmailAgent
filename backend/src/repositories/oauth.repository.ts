import type { Db, Tx } from './base.js';
import type { Prisma } from '../generated/prisma/client.js';
export class OAuthRepository {
  constructor(private db: Db) {}
  find(userId: string, tx: Tx = this.db) {
    return tx.oAuthToken.findUnique({ where: { userId } });
  }
  save(
    userId: string,
    data: Omit<Prisma.OAuthTokenUncheckedCreateInput, 'userId'>,
    tx: Tx = this.db,
  ) {
    return tx.oAuthToken.upsert({ where: { userId }, create: { ...data, userId }, update: data });
  }
  refresh(
    userId: string,
    connectionId: string,
    data: { encryptedAccessToken: string; tokenExpiresAt: Date; encryptedRefreshToken?: string },
  ) {
    return this.db.oAuthToken.updateMany({ where: { userId, connectionId }, data });
  }
  remove(userId: string, tx: Tx = this.db) {
    return tx.oAuthToken.deleteMany({ where: { userId } });
  }
  state(data: Prisma.OAuthStateCreateInput) {
    return this.db.oAuthState.create({ data });
  }
  async consume(stateHash: string, browserBindingHash: string) {
    return this.db.$transaction(async (tx) => {
      const state = await tx.oAuthState.findUnique({ where: { stateHash } });
      if (!state) return null;
      const result = await tx.oAuthState.updateMany({
        where: {
          id: state.id,
          browserBindingHash,
          consumedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { consumedAt: new Date() },
      });
      return result.count ? state : null;
    });
  }
}
