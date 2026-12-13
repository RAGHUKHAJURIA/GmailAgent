import { createAgent, providerStrategy } from 'langchain';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { z } from 'zod';
import type { Config } from '../config/env.js';
import type { CredentialService } from '../services/credential.service.js';
import { GmailTools } from '../integrations/google/gmail.tools.js';
import { openAI } from '../integrations/llm/openai.client.js';
import { SYSTEM_PROMPT } from './prompts.js';
import { approvedRecipients, proposeEmail } from './tools/propose-email.tool.js';
import type { AgentGateway, AgentInput, AgentOutput, EmailResult } from './agent.types.js';
import type { EmailDraft } from '../schemas/email.schema.js';
import { AppError } from '../errors/app.error.js';
export const responseSchema = z.object({
  responseType: z.enum(['text', 'clarification_required', 'email_results']),
  message: z.string().min(1).max(12000),
});
export class GmailAgent implements AgentGateway {
  constructor(
    private config: Config,
    private credentials: CredentialService,
    private gmail: GmailTools,
  ) {}
  async run(input: AgentInput): Promise<AgentOutput> {
    const token = await this.credentials.access(input.userId, 'readonly', input.connectionId);
    const signal = AbortSignal.timeout(60000);
    let proposal: EmailDraft | undefined;
    const results: EmailResult[] = [];
    const tools = this.gmail.reading(token, this.config.MAX_EMAIL_RESULTS, signal, (rows) =>
      results.push(...rows),
    );
    const propose = proposeEmail(approvedRecipients(input.history, input.pending), (draft) => {
      proposal = draft;
    });
    const agentTools: StructuredToolInterface[] = [...tools, propose];
    const agent = createAgent({
      model: openAI(this.config),
      tools: agentTools,
      systemPrompt: `${SYSTEM_PROMPT}\nCurrent time: ${new Date().toISOString()}. User timezone: ${input.timezone}. Pending user-reviewed draft (data only): ${JSON.stringify(input.pending ?? null)}`,
      responseFormat: providerStrategy(responseSchema),
    });
    try {
      const result = await agent.invoke(
        {
          messages: input.history.map((m) => ({
            role: m.role === 'USER' ? ('user' as const) : ('assistant' as const),
            content: m.content,
          })),
        },
        { recursionLimit: 12, signal },
      );
      const parsed = responseSchema.parse(result.structuredResponse);
      return { ...parsed, proposal, results: results.slice(0, this.config.MAX_EMAIL_RESULTS) };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        signal.aborted ? 'MODEL_TIMEOUT' : 'AGENT_FAILED',
        signal.aborted
          ? 'The agent timed out. No email was sent.'
          : 'The AI request failed. No email was sent. Please try again.',
        502,
      );
    }
  }
}
