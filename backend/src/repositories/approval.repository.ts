import type { Db, Tx } from './base.js';
import type { ApprovalStatus, Prisma } from '../generated/prisma/client.js';
export class ApprovalRepository {
  constructor(private db: Db) {}
  find(userId: string, id: string, tx: Tx = this.db) {
    return tx.emailApproval.findFirst({ where: { id, userId } });
  }
  list(userId: string, conversationId: string, tx: Tx = this.db) {
    return tx.emailApproval.findMany({
      where: { userId, conversationId },
      orderBy: { draftVersion: 'asc' },
    });
  }
  pending(userId: string, conversationId: string, tx: Tx = this.db) {
    return tx.emailApproval.findFirst({ where: { userId, conversationId, status: 'PENDING' } });
  }
  latest(userId: string, conversationId: string, tx: Tx = this.db) {
    return tx.emailApproval.findFirst({
      where: { userId, conversationId },
      orderBy: { draftVersion: 'desc' },
    });
  }
  sending(userId: string, conversationId?: string, tx: Tx = this.db) {
    return tx.emailApproval.count({ where: { userId, conversationId, status: 'SENDING' } });
  }
  create(data: Prisma.EmailApprovalUncheckedCreateInput, tx: Tx) {
    return tx.emailApproval.create({ data });
  }
  transition(
    userId: string,
    id: string,
    from: ApprovalStatus,
    to: ApprovalStatus,
    data: Prisma.EmailApprovalUpdateManyMutationInput = {},
    tx: Tx = this.db,
  ) {
    return tx.emailApproval.updateMany({
      where: { id, userId, status: from },
      data: { ...data, status: to },
    });
  }
  claim(userId: string, id: string, draftVersion: number, senderAccountId: string, tx: Tx) {
    return tx.emailApproval.updateMany({
      where: {
        id,
        userId,
        draftVersion,
        senderAccountId,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
      data: { status: 'SENDING', approvedAt: new Date() },
    });
  }
  invalidate(userId: string, tx: Tx) {
    return tx.emailApproval.updateMany({
      where: { userId, status: 'PENDING' },
      data: { status: 'SUPERSEDED' },
    });
  }
  expire(userId: string, tx: Tx = this.db) {
    return tx.emailApproval.updateMany({
      where: { userId, status: 'PENDING', expiresAt: { lte: new Date() } },
      data: { status: 'EXPIRED' },
    });
  }
  recover(before: Date) {
    return this.db.emailApproval.updateMany({
      where: { status: 'SENDING', updatedAt: { lt: before } },
      data: { status: 'UNKNOWN', errorCode: 'PROCESS_INTERRUPTED' },
    });
  }
}
