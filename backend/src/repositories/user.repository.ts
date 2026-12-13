import type { Db, Tx } from './base.js';
export class UserRepository {
  constructor(private db: Db) {}
  find(id: string, tx: Tx = this.db) {
    return tx.user.findUnique({ where: { id } });
  }
  upsert(
    identity: { googleSub: string; email: string; fullName?: string; profilePicture?: string },
    tx: Tx = this.db,
  ) {
    return tx.user.upsert({
      where: { googleSub: identity.googleSub },
      create: identity,
      update: identity,
    });
  }
}
