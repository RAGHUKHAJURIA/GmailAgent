import type { EmailDraft } from '../schemas/email.schema.js';
export interface EmailResult {
  id?: string;
  threadId?: string;
  sender?: string;
  subject?: string;
  date?: string;
  snippet?: string;
  content?: string;
  summary?: string;
}
export interface AgentInput {
  userId: string;
  connectionId: string;
  history: { role: 'USER' | 'ASSISTANT'; content: string }[];
  pending?: EmailDraft;
  timezone: string;
}
export interface AgentOutput {
  responseType: 'text' | 'clarification_required' | 'email_results';
  message: string;
  proposal?: EmailDraft;
  results: EmailResult[];
}
export interface AgentGateway {
  run(input: AgentInput): Promise<AgentOutput>;
}
