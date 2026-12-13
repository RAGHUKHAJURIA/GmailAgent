import type { Config } from './env.js';
import { createDatabase } from './database.js';
import { TransactionRepository } from '../repositories/base.js';
import { UserRepository } from '../repositories/user.repository.js';
import { OAuthRepository } from '../repositories/oauth.repository.js';
import { SessionRepository } from '../repositories/session.repository.js';
import { ConversationRepository } from '../repositories/conversation.repository.js';
import { MessageRepository } from '../repositories/message.repository.js';
import { ApprovalRepository } from '../repositories/approval.repository.js';
import { Encryption } from '../utils/encryption.js';
import { GoogleOAuthClient, type GoogleGateway } from '../integrations/google/oauth.client.js';
import { GmailTools } from '../integrations/google/gmail.tools.js';
import { GmailAgent } from '../agents/gmail.agent.js';
import type { AgentGateway } from '../agents/agent.types.js';
import { AuthService } from '../services/auth.service.js';
import { SessionService } from '../services/session.service.js';
import { CredentialService } from '../services/credential.service.js';
import { ConversationService } from '../services/conversation.service.js';
import { ApprovalService } from '../services/approval.service.js';
import { GmailService } from '../services/gmail.service.js';
import { AgentService } from '../services/agent.service.js';
import { ChatService } from '../services/chat.service.js';
import { AuthController } from '../controllers/auth.controller.js';
import { ConversationController } from '../controllers/conversation.controller.js';
import { ApprovalController } from '../controllers/approval.controller.js';
import { ChatController } from '../controllers/chat.controller.js';
import { HealthController } from '../controllers/health.controller.js';
export function dependencies(
  config: Config,
  overrides: {
    google?: GoogleGateway;
    agent?: AgentGateway;
    gmail?: Pick<GmailService, 'send'>;
  } = {},
) {
  const db = createDatabase(config.DATABASE_URL),
    transactions = new TransactionRepository(db),
    users = new UserRepository(db),
    oauth = new OAuthRepository(db),
    sessionRepo = new SessionRepository(db),
    conversations = new ConversationRepository(db),
    messages = new MessageRepository(db),
    approvals = new ApprovalRepository(db),
    encryption = new Encryption(config.TOKEN_ENCRYPTION_KEY);
  const google = overrides.google ?? new GoogleOAuthClient(config),
    sessions = new SessionService(sessionRepo, config),
    auth = new AuthService(
      oauth,
      users,
      sessionRepo,
      approvals,
      transactions,
      google,
      encryption,
      sessions,
    ),
    credentials = new CredentialService(oauth, approvals, transactions, google, encryption),
    gmailTools = new GmailTools(),
    gmail = overrides.gmail ?? new GmailService(credentials, gmailTools),
    agent = new AgentService(overrides.agent ?? new GmailAgent(config, credentials, gmailTools));
  const approval = new ApprovalService(
      approvals,
      conversations,
      messages,
      oauth,
      users,
      transactions,
      gmail,
      config,
    ),
    conversation = new ConversationService(conversations, messages, approvals, transactions),
    chat = new ChatService(
      conversations,
      messages,
      approvals,
      oauth,
      transactions,
      agent,
      approval,
      config,
    );
  return {
    db,
    sessions,
    approval,
    auth,
    credentials,
    repositories: { users, oauth, sessionRepo, conversations, messages, approvals },
    controllers: {
      auth: new AuthController(auth, sessions, config),
      conversation: new ConversationController(conversation),
      approval: new ApprovalController(approval),
      chat: new ChatController(chat),
      health: new HealthController(transactions),
    },
  };
}
export type Dependencies = ReturnType<typeof dependencies>;
