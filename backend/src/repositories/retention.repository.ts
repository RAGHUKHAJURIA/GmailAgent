import type { Db } from './base.js';
export class RetentionRepository {
  constructor(private db: Db) {}
  // No Gmail API calls: local data only. The conversation lock serializes sends/deletion.
  async purge(before: Date, apply: boolean) {
    return this.db.$transaction(async (tx) => {
      const conversations = await tx.$queryRaw<
        { id: string }[]
      >`SELECT c.id FROM "Conversation" c WHERE c."updatedAt" < ${before} AND (c."busyUntil" IS NULL OR c."busyUntil" < now()) AND NOT EXISTS (SELECT 1 FROM "EmailApproval" a WHERE a."conversationId"=c.id AND a.status='SENDING') FOR UPDATE OF c SKIP LOCKED`;
      if (apply) {
        await tx.conversation.deleteMany({
          where: {
            id: { in: conversations.map((c) => c.id) },
            approvals: { none: { status: 'SENDING' } },
          },
        });
        await tx.session.deleteMany({
          where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { not: null } }] },
        });
        await tx.oAuthState.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      }
      return { eligibleConversations: conversations.length, applied: apply };
    });
  }
}
