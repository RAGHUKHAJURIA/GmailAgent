import {
  GmailSearch,
  GmailGetMessage,
  GmailGetThread,
  GmailSendMessage,
} from '@langchain/community/tools/gmail';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { EmailDraft } from '../../schemas/email.schema.js';
import type { EmailResult } from '../../agents/agent.types.js';
import { AppError } from '../../errors/app.error.js';
type GmailTool = GmailSearch | GmailGetMessage | GmailGetThread | GmailSendMessage;
// Keep the official tool implementation; apply transport policy to its isolated client.
export function secureTool<T extends GmailTool>(instance: T, signal: AbortSignal): T {
  instance.decodeBody = (body: string) => Buffer.from(body, 'base64url').toString('utf8');
  const original = instance.getGmailClient.bind(instance);
  instance.getGmailClient = async () => {
    const client = await original();
    client.context._options = {
      ...client.context._options,
      retry: false,
      retryConfig: { retry: 0, noResponseRetries: 0 },
      timeout: 15000,
      signal,
      maxContentLength: 2_000_000,
    };
    return client;
  };
  return instance;
}
const asString = (v: unknown): string | undefined =>
  typeof v === 'string'
    ? v
    : v && typeof v === 'object' && 'value' in v && typeof v.value === 'string'
      ? v.value
      : undefined;
export function normalizeGmail(raw: string, max: number, messageId?: string): EmailResult[] {
  const newline = raw.indexOf('\n');
  const json = JSON.parse(newline >= 0 ? raw.slice(newline + 1) : raw) as unknown;
  const rows = Array.isArray(json) ? json : [json];
  return rows.slice(0, max).map((row: unknown) => {
    const r = z.record(z.string(), z.unknown()).parse(row);
    return {
      id: asString(r.id) ?? messageId,
      threadId: asString(r.threadId),
      sender: asString(r.sender) ?? asString(r.from),
      subject: asString(r.subject),
      date: asString(r.date),
      snippet: asString(r.snippet)?.slice(0, 1000),
      content: asString(r.body)?.slice(0, 6000),
    };
  });
}
export class GmailTools {
  reading(
    accessToken: string,
    max: number,
    signal: AbortSignal,
    collect: (rows: EmailResult[]) => void,
  ) {
    const params = {
      credentials: { accessToken },
      scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    };
    const search = secureTool(new GmailSearch(params), signal),
      message = secureTool(new GmailGetMessage(params), signal),
      thread = secureTool(new GmailGetThread(params), signal);
    let calls = 0,
      total = 0;
    const invoke = async (run: () => Promise<unknown>, id?: string) => {
      if (++calls > 8 || signal.aborted)
        throw new AppError('TOOL_LIMIT', 'Gmail tool limit exceeded', 422);
      try {
        const raw = await run();
        if (typeof raw !== 'string') throw new Error('Invalid Gmail output');
        const rows = normalizeGmail(raw, max, id);
        const bounded = rows.map((r) => {
          const remaining = Math.max(0, 24000 - total);
          const content = (r.content ?? '').slice(0, remaining);
          total += content.length;
          return { ...r, content };
        });
        collect(bounded);
        return JSON.stringify({ untrustedEmailData: bounded });
      } catch (error) {
        if (error instanceof Error && error.message.includes('No messages returned from Gmail'))
          return JSON.stringify({ untrustedEmailData: [] });
        throw new AppError(
          'GMAIL_READ_FAILED',
          'Gmail could not read these messages. Some message formats are unsupported; try another search or reconnect.',
          502,
        );
      }
    };
    return [
      tool(
        async (args) =>
          invoke(() =>
            search.invoke({
              ...args,
              maxResults: Math.min(args.maxResults ?? 5, max),
              resource: 'messages',
            }),
          ),
        {
          name: search.name,
          description: search.description,
          schema: z.object({
            query: z.string().max(500),
            maxResults: z.number().int().min(1).max(max).optional(),
          }),
        },
      ),
      tool(async (args) => invoke(() => message.invoke(args), args.messageId), {
        name: message.name,
        description: message.description,
        schema: z.object({
          messageId: z
            .string()
            .regex(/^[a-fA-F0-9]+$/)
            .max(100),
        }),
      }),
      tool(async (args) => invoke(() => thread.invoke(args)), {
        name: thread.name,
        description: thread.description,
        schema: z.object({
          threadId: z
            .string()
            .regex(/^[a-fA-F0-9]+$/)
            .max(100),
        }),
      }),
    ];
  }
  async send(
    accessToken: string,
    draft: EmailDraft,
  ): Promise<{ status: 'SENT' | 'UNKNOWN'; gmailMessageId?: string; errorCode?: string }> {
    const signal = AbortSignal.timeout(20000);
    const sender = secureTool(
      new GmailSendMessage({
        credentials: { accessToken },
        scopes: ['https://www.googleapis.com/auth/gmail.send'],
      }),
      signal,
    );
    try {
      const raw = await sender.invoke({
        to: [draft.recipientEmail],
        subject: draft.subject,
        message: draft.body,
      });
      const match =
        typeof raw === 'string' ? /^Message sent\. Message Id: ([a-fA-F0-9]+)$/.exec(raw) : null;
      if (match?.[1]) return { status: 'SENT', gmailMessageId: match[1] };
      return { status: 'UNKNOWN', errorCode: 'UNRECOGNIZED_GMAIL_RESPONSE' };
    } catch {
      return { status: 'UNKNOWN', errorCode: 'GMAIL_SEND_UNCERTAIN' };
    }
  }
}
