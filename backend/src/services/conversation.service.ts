import { ConversationRepository } from '../repositories/conversation.repository.js';
import { MessageRepository } from '../repositories/message.repository.js';
import { ApprovalRepository } from '../repositories/approval.repository.js';
import { TransactionRepository, lockConversation } from '../repositories/base.js';
import { requireValue, conflict } from '../errors/app.error.js';
export class ConversationService {
  constructor(
    private conversations: ConversationRepository,
    private messages: MessageRepository,
    private approvals: ApprovalRepository,
    private transactions: TransactionRepository,
  ) {}
  create(userId: string, title = 'New conversation') {
    return this.conversations.create(userId, title);
  }
  list(userId: string) {
    return this.conversations.list(userId);
  }
  async get(userId: string, id: string) {
    return requireValue(await this.conversations.find(userId, id));
  }
  async history(userId: string, id: string) {
    await this.get(userId, id);
    await this.approvals.expire(userId);
    return {
      messages: await this.messages.list(id),
      approvals: await this.approvals.list(userId, id),
    };
  }
  async rename(userId: string, id: string, title: string) {
    await this.get(userId, id);
    await this.conversations.rename(userId, id, title);
    return this.get(userId, id);
  }
  async remove(userId: string, id: string) {
    await this.transactions.run(async (tx) => {
      await lockConversation(tx, id, userId);
      const c = requireValue(await this.conversations.find(userId, id, tx));
      if (
        (c.busyUntil && c.busyUntil > new Date()) ||
        (await this.approvals.sending(userId, id, tx))
      )
        conflict('Wait for the current operation before deleting this conversation.');
      await this.conversations.remove(userId, id, tx);
    });
    return { deleted: true };
  }
}
