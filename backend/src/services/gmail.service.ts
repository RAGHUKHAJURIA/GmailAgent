import type { CredentialService } from './credential.service.js';
import type { GmailTools } from '../integrations/google/gmail.tools.js';
import type { EmailDraft } from '../schemas/email.schema.js';
import { AppError } from '../errors/app.error.js';
export class GmailService {
  constructor(
    private credentials: CredentialService,
    private tools: GmailTools,
  ) {}
  async send(
    userId: string,
    connectionId: string,
    draft: EmailDraft,
  ): Promise<{
    status: 'SENT' | 'FAILED' | 'UNKNOWN';
    gmailMessageId?: string;
    errorCode?: string;
  }> {
    let accessToken: string;
    try {
      accessToken = await this.credentials.access(userId, 'send', connectionId);
    } catch (error) {
      return {
        status: 'FAILED',
        errorCode: error instanceof AppError ? error.code : 'CREDENTIALS_UNAVAILABLE',
      };
    }
    return this.tools.send(accessToken, draft);
  }
}
