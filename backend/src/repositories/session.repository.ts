import type { Db, Tx } from './base.js';
export class SessionRepository {
  constructor(private db: Db) {}
  create(userId: string, tokenHash: string, expiresAt: Date, tx: Tx = this.db) {
    return tx.session.create({ data: { userId, tokenHash, expiresAt } });
  }
  find(tokenHash: string) {
    return this.db.session.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { user: true },
    });
  }
  revoke(tokenHash: string) {
    return this.db.session.updateMany({ where: { tokenHash }, data: { revokedAt: new Date() } });
  }
  revokeAll(userId: string, tx: Tx = this.db) {
    return tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
