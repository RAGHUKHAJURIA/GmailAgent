import type { Config } from '../config/env.js';
import type { EmailApproval, ApprovalStatus } from '../generated/prisma/client.js';
import { ApprovalRepository } from '../repositories/approval.repository.js';
import { ConversationRepository } from '../repositories/conversation.repository.js';
import { MessageRepository } from '../repositories/message.repository.js';
import { OAuthRepository } from '../repositories/oauth.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { TransactionRepository, lockConversation, type Tx } from '../repositories/base.js';
import { emailSchema, type EmailDraft } from '../schemas/email.schema.js';
import { AppError, conflict, requireValue } from '../errors/app.error.js';
import type { GmailService } from './gmail.service.js';
export const transitions: Record<ApprovalStatus, ApprovalStatus[]> = {
  PENDING: ['SENDING', 'REJECTED', 'SUPERSEDED', 'EXPIRED'],
  SENDING: ['SENT', 'FAILED', 'UNKNOWN'],
  SENT: [],
  FAILED: [],
  UNKNOWN: [],
  REJECTED: [],
  SUPERSEDED: [],
  EXPIRED: [],
};
export function validateTransition(from: ApprovalStatus, to: ApprovalStatus) {
  if (!transitions[from].includes(to)) conflict(`Cannot change ${from} to ${to}`);
}
export function preview(a: EmailApproval) {
  return {
    approvalId: a.id,
    conversationId: a.conversationId,
    draftVersion: a.draftVersion,
    from: a.senderEmail,
    to: a.recipientEmail,
    subject: a.subject,
    body: a.body,
    status: a.status,
    expiresAt: a.expiresAt.toISOString(),
    gmailMessageId: a.gmailMessageId,
    errorCode: a.errorCode,
  };
}
export class ApprovalService {
  constructor(
    private approvals: ApprovalRepository,
    private conversations: ConversationRepository,
    private messages: MessageRepository,
    private oauth: OAuthRepository,
    private users: UserRepository,
    private transactions: TransactionRepository,
    private gmail: Pick<GmailService, 'send'>,
    private config: Config,
  ) {}
  async get(userId: string, id: string) {
    await this.approvals.expire(userId);
    return preview(requireValue(await this.approvals.find(userId, id)));
  }
  private async transition(a: EmailApproval, to: ApprovalStatus, tx: Tx) {
    validateTransition(a.status, to);
    const result = await this.approvals.transition(
      a.userId,
      a.id,
      a.status,
      to,
      to === 'REJECTED' ? { rejectedAt: new Date() } : {},
      tx,
    );
    if (!result.count) conflict();
  }
  async propose(
    userId: string,
    conversationId: string,
    input: EmailDraft,
    expected?: { id: string; version: number },
    connectionId?: string,
  ) {
    const draft = emailSchema.parse(input);
    return this.transactions.run(async (tx) => {
      await lockConversation(tx, conversationId, userId);
      requireValue(await this.conversations.find(userId, conversationId, tx));
      if (await this.approvals.sending(userId, conversationId, tx))
        conflict('A send is already processing.');
      const connection = requireValue(await this.oauth.find(userId, tx), 'Connect Gmail first');
      if (connectionId && connection.connectionId !== connectionId)
        conflict('Gmail connection changed');
      const user = requireValue(await this.users.find(userId, tx));
      await this.approvals.expire(userId, tx);
      const old = await this.approvals.pending(userId, conversationId, tx);
      if (expected && (!old || old.id !== expected.id || old.draftVersion !== expected.version))
        conflict();
      if (old) await this.transition(old, 'SUPERSEDED', tx);
      const latest = await this.approvals.latest(userId, conversationId, tx);
      const approval = await this.approvals.create(
        {
          ...draft,
          userId,
          conversationId,
          senderAccountId: connection.connectionId,
          senderEmail: user.email,
          draftVersion: (latest?.draftVersion ?? 0) + 1,
          supersedesId: old?.id,
          expiresAt: new Date(Date.now() + this.config.APPROVAL_EXPIRY_MINUTES * 60000),
        },
        tx,
      );
      await this.messages.create(
        {
          conversationId,
          role: 'ASSISTANT',
          messageType: 'EMAIL_PREVIEW',
          content: 'Please review the email. Use Approve and Send to authorize it.',
          metadataJson: { approvalId: approval.id },
        },
        tx,
      );
      return preview(approval);
    });
  }
  async edit(userId: string, id: string, version: number, input: EmailDraft) {
    const old = requireValue(await this.approvals.find(userId, id));
    return this.propose(userId, old.conversationId, input, { id, version });
  }
  async reject(userId: string, id: string, version: number) {
    await this.approvals.expire(userId);
    const old = requireValue(await this.approvals.find(userId, id));
    await this.transactions.run(async (tx) => {
      await lockConversation(tx, old.conversationId, userId);
      const a = requireValue(await this.approvals.find(userId, id, tx));
      this.validatePending(a, version);
      await this.transition(a, 'REJECTED', tx);
      await this.messages.create(
        {
          conversationId: a.conversationId,
          role: 'ASSISTANT',
          messageType: 'STATUS',
          content: 'Email rejected. Nothing was sent.',
        },
        tx,
      );
    });
    return this.get(userId, id);
  }
  private validatePending(a: EmailApproval, version: number) {
    if (a.status !== 'PENDING' || a.draftVersion !== version) conflict();
    if (a.expiresAt <= new Date())
      throw new AppError('APPROVAL_EXPIRED', 'This approval expired. Create a fresh draft.', 409);
  }
  async approve(userId: string, id: string, version: number) {
    await this.approvals.expire(userId);
    const old = requireValue(await this.approvals.find(userId, id));
    const a = await this.transactions.run(async (tx) => {
      await lockConversation(tx, old.conversationId, userId);
      const a = requireValue(await this.approvals.find(userId, id, tx));
      this.validatePending(a, version);
      validateTransition(a.status, 'SENDING');
      const connection = await this.oauth.find(userId, tx);
      const user = await this.users.find(userId, tx);
      if (
        !connection ||
        connection.connectionId !== a.senderAccountId ||
        user?.email !== a.senderEmail
      )
        conflict('The sender account changed. Create a fresh draft.');
      if (!connection.scopes.includes('https://www.googleapis.com/auth/gmail.send'))
        throw new AppError('MISSING_SCOPES', 'Gmail send permission missing', 403);
      const c = requireValue(await this.conversations.find(userId, a.conversationId, tx));
      if (c.busyUntil && c.busyUntil > new Date())
        conflict('Wait until the chat response finishes before approving.');
      const claimed = await this.approvals.claim(userId, id, version, a.senderAccountId, tx);
      if (!claimed.count) conflict();
      return a;
    });
    let status: 'SENT' | 'FAILED' | 'UNKNOWN' = 'UNKNOWN',
      gmailMessageId: string | undefined,
      errorCode: string | undefined;
    try {
      const result = await this.gmail.send(
        userId,
        a.senderAccountId,
        emailSchema.parse({ recipientEmail: a.recipientEmail, subject: a.subject, body: a.body }),
      );
      status = result.status;
      gmailMessageId = result.gmailMessageId;
      errorCode = result.errorCode;
    } catch {
      errorCode = 'SEND_OUTCOME_UNKNOWN';
    }
    validateTransition('SENDING', status);
    await this.transactions.run(async (tx) => {
      const changed = await this.approvals.transition(
        userId,
        id,
        'SENDING',
        status,
        { gmailMessageId, errorCode, ...(status === 'SENT' ? { sentAt: new Date() } : {}) },
        tx,
      );
      if (!changed.count) conflict('Send result requires reconciliation');
      await this.messages.create(
        {
          conversationId: a.conversationId,
          role: 'ASSISTANT',
          messageType: 'STATUS',
          content:
            status === 'SENT'
              ? `Email sent successfully to ${a.recipientEmail}.`
              : status === 'UNKNOWN'
                ? 'Send outcome unknown. Check your Gmail Sent folder before initiating another send.'
                : 'Email was not sent. Reconnect or create a fresh draft after resolving the error.',
        },
        tx,
      );
    });
    return this.get(userId, id);
  }
  recover() {
    return this.approvals.recover(new Date(Date.now() - 5 * 60000));
  }
}
