import type { Db, Tx } from './base.js';
export class ConversationRepository {
  constructor(private db: Db) {}
  create(userId: string, title: string) {
    return this.db.conversation.create({ data: { userId, title } });
  }
  list(userId: string) {
    return this.db.conversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  }
  find(userId: string, id: string, tx: Tx = this.db) {
    return tx.conversation.findFirst({ where: { id, userId } });
  }
  rename(userId: string, id: string, title: string) {
    return this.db.conversation.updateMany({ where: { id, userId }, data: { title } });
  }
  remove(userId: string, id: string, tx: Tx) {
    return tx.conversation.deleteMany({ where: { id, userId } });
  }
  busy(id: string, busyUntil: Date | null, tx: Tx = this.db) {
    return tx.conversation.update({ where: { id }, data: { busyUntil, updatedAt: new Date() } });
  }
}
