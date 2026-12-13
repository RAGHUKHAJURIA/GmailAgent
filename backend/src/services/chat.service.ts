import type { Config } from '../config/env.js';
import { TransactionRepository, lockConversation } from '../repositories/base.js';
import { ConversationRepository } from '../repositories/conversation.repository.js';
import { MessageRepository } from '../repositories/message.repository.js';
import { ApprovalRepository } from '../repositories/approval.repository.js';
import { OAuthRepository } from '../repositories/oauth.repository.js';
import { ApprovalService } from './approval.service.js';
import { AgentService } from './agent.service.js';
import { AppError, conflict, requireValue } from '../errors/app.error.js';
import { approvedRecipients } from '../agents/tools/propose-email.tool.js';
import type { Prisma } from '../generated/prisma/client.js';
export class ChatService {
  constructor(
    private conversations: ConversationRepository,
    private messages: MessageRepository,
    private approvals: ApprovalRepository,
    private oauth: OAuthRepository,
    private transactions: TransactionRepository,
    private agent: AgentService,
    private approvalService: ApprovalService,
    private config: Config,
  ) {}
  async chat(
    userId: string,
    input: { conversationId: string; clientMessageId: string; message: string; timezone?: string },
  ) {
    const { conversationId, clientMessageId, message } = input;
    const connection = await this.transactions.run(async (tx) => {
      await lockConversation(tx, conversationId, userId);
      const c = requireValue(await this.conversations.find(userId, conversationId, tx));
      if (await this.messages.findClient(conversationId, clientMessageId, tx))
        throw new AppError(
          'DUPLICATE_MESSAGE',
          'This request was already accepted. Refresh the conversation.',
          409,
        );
      if (
        (c.busyUntil && c.busyUntil > new Date()) ||
        (await this.approvals.sending(userId, conversationId, tx))
      )
        conflict('Wait for the current operation to finish.');
      const connection = requireValue(await this.oauth.find(userId, tx), 'Connect Gmail first');
      await this.conversations.busy(conversationId, new Date(Date.now() + 90000), tx);
      await this.messages.create(
        { conversationId, clientMessageId, role: 'USER', content: message },
        tx,
      );
      return connection;
    });
    try {
      const history = await this.messages.list(conversationId, undefined, 30);
      const old = await this.approvals.pending(userId, conversationId);
      const pending = old
        ? { recipientEmail: old.recipientEmail, subject: old.subject, body: old.body }
        : undefined;
      const context = history.map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
      const result = await this.agent.run({
        userId,
        connectionId: connection.connectionId,
        history: context,
        pending,
        timezone: input.timezone ?? this.config.DEFAULT_TIMEZONE,
      });
      if (result.proposal) {
        if (!approvedRecipients(context, pending).has(result.proposal.recipientEmail.toLowerCase()))
          throw new AppError(
            'UNTRUSTED_RECIPIENT',
            'Please provide the recipient email address in chat.',
            422,
          );
        const emailPreview = await this.approvalService.propose(
          userId,
          conversationId,
          result.proposal,
          old ? { id: old.id, version: old.draftVersion } : undefined,
          connection.connectionId,
        );
        return {
          conversationId,
          responseType: 'approval_required',
          message: 'Please review the email.',
          emailPreview,
        };
      }
      await this.messages.create({
        conversationId,
        role: 'ASSISTANT',
        messageType: result.results.length ? 'EMAIL_RESULTS' : 'TEXT',
        content: result.message,
        metadataJson: result.results.length
          ? (JSON.parse(JSON.stringify({ results: result.results })) as Prisma.InputJsonValue)
          : undefined,
      });
      return {
        conversationId,
        responseType: result.responseType,
        message: result.message,
        results: result.results,
      };
    } catch (error) {
      await this.messages.create({
        conversationId,
        role: 'ASSISTANT',
        messageType: 'ERROR',
        content:
          error instanceof AppError ? error.message : 'The request failed. No email was sent.',
      });
      throw error;
    } finally {
      await this.conversations.busy(conversationId, null);
    }
  }
}
