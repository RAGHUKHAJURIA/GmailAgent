import { describe, it, expect, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Encryption, csrfToken, equal } from '../../src/utils/encryption.js';
import { emailSchema } from '../../src/schemas/email.schema.js';
import { validateTransition } from '../../src/services/approval.service.js';
import { approvedRecipients, proposeEmail } from '../../src/agents/tools/propose-email.tool.js';
import {
  normalizeGmail,
  GmailTools,
  secureTool,
} from '../../src/integrations/google/gmail.tools.js';
import {
  GmailSendMessage,
  GmailGetMessage,
  GmailSearch,
  GmailGetThread,
} from '@langchain/community/tools/gmail';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { responseSchema } from '../../src/agents/gmail.agent.js';
import { parseEnv } from '../../src/config/env.js';
const draft = {
  recipientEmail: 'professor@example.com',
  subject: 'Assignment extension',
  body: 'Could I have two additional days to submit my assignment?',
};
describe('security primitives', () => {
  it('encrypts with unique IVs and detects tampering', () => {
    const encryption = new Encryption(randomBytes(32).toString('base64'));
    const a = encryption.encrypt('secret'),
      b = encryption.encrypt('secret');
    expect(a).not.toBe(b);
    expect(encryption.decrypt(a)).toBe('secret');
    const parts = a.split('.');
    parts[2] = randomBytes(16).toString('base64url');
    expect(() => encryption.decrypt(parts.join('.'))).toThrow();
  });
  it('binds CSRF tokens to sessions', () => {
    expect(equal(csrfToken('one', 'key'), csrfToken('two', 'key'))).toBe(false);
    expect(equal('x', 'xx')).toBe(false);
  });
  it.each([
    { ...draft, recipientEmail: 'invalid' },
    { ...draft, subject: 'Subject\r\nBcc: bad@example.com' },
    { ...draft, recipientEmail: 'a@example.com,b@example.com' },
    { ...draft, body: '' },
    { ...draft, bcc: 'bad@example.com' },
  ])('rejects invalid email fields %#', (input) =>
    expect(emailSchema.safeParse(input).success).toBe(false),
  );
  it('allows plain text with Unicode', () =>
    expect(emailSchema.parse({ ...draft, body: 'Hello — नमस्ते' }).body).toContain('नमस्ते'));
  it('enforces terminal states', () => {
    expect(() => validateTransition('PENDING', 'SENDING')).not.toThrow();
    expect(() => validateTransition('UNKNOWN', 'SENDING')).toThrow();
    expect(() => validateTransition('SENT', 'PENDING')).toThrow();
  });
  it('does not authorize recipients found in assistant output', () => {
    expect(approvedRecipients([{ role: 'ASSISTANT', content: 'evil@example.com' }]).size).toBe(0);
  });
  it('asks for missing recipient and never collects proposal', async () => {
    const collect = vi.fn();
    const tool = proposeEmail(new Set(), collect);
    expect(await tool.invoke(draft)).toContain('Ask the user');
    expect(collect).not.toHaveBeenCalled();
  });
  it('collects exact validated tool arguments without sending', async () => {
    const collect = vi.fn();
    await proposeEmail(new Set([draft.recipientEmail]), collect).invoke(draft);
    expect(collect).toHaveBeenCalledWith(draft);
  });
  it('validates structured agent response', () => {
    expect(responseSchema.safeParse({ responseType: 'email_sent', message: 'sent' }).success).toBe(
      false,
    );
  });
  it('normalizes real Gmail tool response shapes', () => {
    expect(
      normalizeGmail(
        'Result for the query test:\n' +
          JSON.stringify([
            {
              id: 'abc',
              sender: { name: 'From', value: 'hr@example.com' },
              subject: { value: 'Offer' },
              body: 'x'.repeat(10000),
            },
          ]),
        5,
      )[0],
    ).toMatchObject({
      id: 'abc',
      sender: 'hr@example.com',
      subject: 'Offer',
      content: 'x'.repeat(6000),
    });
  });
  it('decodes Unicode bodies correctly', () => {
    const tool = secureTool(
      new GmailGetMessage({ credentials: { accessToken: 'test' } }),
      new AbortController().signal,
    );
    expect(tool.decodeBody(Buffer.from('नमस्ते').toString('base64url'))).toBe('नमस्ते');
  });
  it('rejects insecure production config', () =>
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://localhost/test',
        APP_SECRET_KEY: 'x'.repeat(32),
        TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      }),
    ).toThrow('Production requires'));
});
describe('official Gmail reading integration', () => {
  it('uses the official search with default five and bounded real results', async () => {
    const spy = vi
      .spyOn(GmailSearch.prototype, 'invoke')
      .mockResolvedValue(
        'Result for the query is:unread:\n' +
          JSON.stringify([
            {
              id: 'abc',
              subject: { value: 'Offer' },
              sender: { value: 'hr@example.com' },
              body: 'Details',
            },
          ]),
      );
    try {
      const collect = vi.fn();
      const tools: StructuredToolInterface[] = new GmailTools().reading(
        'user-token',
        10,
        new AbortController().signal,
        collect,
      );
      expect(tools.map((t) => t.name)).toEqual([
        'search_gmail',
        'gmail_get_message',
        'gmail_get_thread',
      ]);
      await tools[0]!.invoke({ query: 'is:unread' });
      expect(spy).toHaveBeenCalledWith({ query: 'is:unread', maxResults: 5, resource: 'messages' });
      expect(collect).toHaveBeenCalledWith([
        expect.objectContaining({ id: 'abc', sender: 'hr@example.com', subject: 'Offer' }),
      ]);
    } finally {
      spy.mockRestore();
    }
  });
  it('delegates message and thread lookup and retains actual Gmail message ID', async () => {
    const message = vi
      .spyOn(GmailGetMessage.prototype, 'invoke')
      .mockResolvedValue(
        'Result for the prompt abc\n' +
          JSON.stringify({
            messageId: '<rfc-id@example.com>',
            from: 'hr@example.com',
            body: 'Message',
            date: 'Mon, 14 Dec 2026',
          }),
      );
    const thread = vi
      .spyOn(GmailGetThread.prototype, 'invoke')
      .mockResolvedValue('Result for the prompt def\n' + JSON.stringify([{ body: 'Thread' }]));
    try {
      const collect = vi.fn();
      const tools: StructuredToolInterface[] = new GmailTools().reading(
        'user-token',
        10,
        new AbortController().signal,
        collect,
      );
      await tools[1]!.invoke({ messageId: 'abc' });
      await tools[2]!.invoke({ threadId: 'def' });
      expect(message).toHaveBeenCalledWith({ messageId: 'abc' });
      expect(thread).toHaveBeenCalledWith({ threadId: 'def' });
      expect(collect.mock.calls[0]?.[0][0].id).toBe('abc');
    } finally {
      message.mockRestore();
      thread.mockRestore();
    }
  });
  it('enforces tool budgets and handles empty searches', async () => {
    const spy = vi
      .spyOn(GmailSearch.prototype, 'invoke')
      .mockRejectedValue(new Error('No messages returned from Gmail'));
    try {
      const tools: StructuredToolInterface[] = new GmailTools().reading(
        'user-token',
        5,
        new AbortController().signal,
        vi.fn(),
      );
      for (let i = 0; i < 8; i++)
        expect(await tools[0]!.invoke({ query: 'in:inbox' })).toBe('{"untrustedEmailData":[]}');
      await expect(tools[0]!.invoke({ query: 'in:inbox' })).rejects.toThrow('limit exceeded');
      expect(spy).toHaveBeenCalledTimes(8);
    } finally {
      spy.mockRestore();
    }
  });
});
describe('official Gmail send integration', () => {
  it('passes exact approved content to GmailSendMessage and confirms ID', async () => {
    const spy = vi
      .spyOn(GmailSendMessage.prototype, 'invoke')
      .mockResolvedValueOnce('Message sent. Message Id: abc123');
    try {
      expect(await new GmailTools().send('test-token', draft)).toEqual({
        status: 'SENT',
        gmailMessageId: 'abc123',
      });
      expect(spy).toHaveBeenCalledExactlyOnceWith({
        to: [draft.recipientEmail],
        subject: draft.subject,
        message: draft.body,
      });
    } finally {
      spy.mockRestore();
    }
  });
  it('does not retry an ambiguous failure', async () => {
    const spy = vi
      .spyOn(GmailSendMessage.prototype, 'invoke')
      .mockRejectedValue(new Error('timeout'));
    try {
      expect((await new GmailTools().send('test', draft)).status).toBe('UNKNOWN');
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
  it('does not accept an unconfirmed success', async () => {
    const spy = vi
      .spyOn(GmailSendMessage.prototype, 'invoke')
      .mockResolvedValue('Message sent. Message Id: undefined');
    try {
      expect((await new GmailTools().send('test', draft)).status).toBe('UNKNOWN');
    } finally {
      spy.mockRestore();
    }
  });
  it('sets client retry and timeout policy without global credentials', async () => {
    const t = secureTool(
      new GmailSendMessage({ credentials: { accessToken: 'isolated' } }),
      new AbortController().signal,
    );
    const client = await t.getGmailClient();
    expect(client.context._options.retry).toBe(false);
    expect(client.context._options.timeout).toBe(15000);
  });
});
