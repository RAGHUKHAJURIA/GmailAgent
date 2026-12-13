import type { Db, Tx } from './base.js';
import type { Prisma } from '../generated/prisma/client.js';
export class MessageRepository {
  constructor(private db: Db) {}
  list(conversationId: string, tx: Tx = this.db, take = 100) {
    return tx.message
      .findMany({ where: { conversationId }, orderBy: { createdAt: 'desc' }, take })
      .then((v) => v.reverse());
  }
  findClient(conversationId: string, clientMessageId: string, tx: Tx = this.db) {
    return tx.message.findUnique({
      where: { conversationId_clientMessageId: { conversationId, clientMessageId } },
    });
  }
  create(data: Prisma.MessageUncheckedCreateInput, tx: Tx = this.db) {
    return tx.message.create({ data });
  }
}
