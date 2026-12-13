import { createAgent, providerStrategy } from 'langchain';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { z } from 'zod';
import type { Config } from '../config/env.js';
import type { CredentialService } from '../services/credential.service.js';
import { GmailTools } from '../integrations/google/gmail.tools.js';
import { chatModel } from '../integrations/llm/model.client.js';
import { SYSTEM_PROMPT } from './prompts.js';
import { approvedRecipients, proposeEmail } from './tools/propose-email.tool.js';
import type { AgentGateway, AgentInput, AgentOutput, EmailResult } from './agent.types.js';
import type { EmailDraft } from '../schemas/email.schema.js';
import { AppError } from '../errors/app.error.js';
import { logger } from '../config/logger.js';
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
      model: chatModel(this.config),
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
      const response = typeof error === 'object' && error !== null && 'response' in error
        ? error.response
        : undefined;
      const responseData = typeof response === 'object' && response !== null && 'data' in response
        ? response.data
        : undefined;
      const providerError = typeof responseData === 'object' && responseData !== null && 'error' in responseData
        ? responseData.error
        : undefined;
      const status = typeof error === 'object' && error !== null && 'status' in error
        ? Number(error.status)
        : typeof error === 'object' && error !== null && 'statusCode' in error
          ? Number(error.statusCode)
          : typeof response === 'object' && response !== null && 'status' in response
            ? Number(response.status)
            : undefined;
      const providerCode = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : typeof providerError === 'object' && providerError !== null && 'code' in providerError && typeof providerError.code === 'string'
          ? providerError.code
          : undefined;
      const provider = this.config.LLM_PROVIDER;
      logger.error({provider,status,code:providerCode},'Agent provider request failed');
      if (signal.aborted)
        throw new AppError('MODEL_TIMEOUT','The AI request timed out. No email was sent. Try again.',502);
      const providerName = provider === 'google' ? 'Gemini' : 'OpenAI';
      if (status === 401 || status === 403 || providerCode === 'API_KEY_INVALID')
        throw new AppError(`${provider.toUpperCase()}_AUTH_FAILED`,`${providerName} rejected the API key or project access. Check the configured key in backend/.env.`,502);
      if (providerCode === 'insufficient_quota' || providerCode === 'credit_balance_exhausted')
        throw new AppError(`${provider.toUpperCase()}_QUOTA_EXHAUSTED`,`${providerName} API project has no available quota. Check its AI Studio/API usage and billing settings, then retry.`,502);
      if (status === 429)
        throw new AppError(`${provider.toUpperCase()}_QUOTA_OR_RATE_LIMIT`,`${providerName} rate limit or quota reached. Check the provider usage limits and retry later.`,502);
      if (status === 400 || status === 404)
        throw new AppError(`${provider.toUpperCase()}_MODEL_REQUEST_FAILED`,`${providerName} rejected the model request. Check that ${this.config.LLM_PROVIDER === 'google' ? this.config.GEMINI_MODEL : this.config.OPENAI_MODEL} is available and supports tool calling and structured output.`,502);
      if (status === 500 || status === 502 || status === 503 || status === 504)
        throw new AppError(
          `${provider.toUpperCase()}_TEMPORARILY_UNAVAILABLE`,
          `${providerName} is temporarily unavailable or overloaded. Your message was saved and no email was sent; wait a little and try again in a new message.`,
          503,
        );
      throw new AppError(
        'AGENT_FAILED',
        'The AI provider request failed. Check the backend terminal for its safe status and error code, then try again. No email was sent.',
        502,
      );
    }
  }
}
