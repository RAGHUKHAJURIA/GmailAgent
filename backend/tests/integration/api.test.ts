import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { dependencies, type Dependencies } from '../../src/config/dependencies.js';
import { parseEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import type { AgentOutput } from '../../src/agents/agent.types.js';
import type { GoogleIdentity } from '../../src/integrations/google/oauth.client.js';
import { hash, Encryption } from '../../src/utils/encryption.js';
import { ChatOpenAI } from '@langchain/openai';
import { AIMessage } from '@langchain/core/messages';
import { GmailAgent } from '../../src/agents/gmail.agent.js';
import { GmailTools } from '../../src/integrations/google/gmail.tools.js';
import { AppError } from '../../src/errors/app.error.js';
import { RetentionRepository } from '../../src/repositories/retention.repository.js';
// Fixed local test database: never accepts DATABASE_URL or remote targets.
const testUrl = 'postgresql://gmail_test:local_test_only@localhost:5433/gmail_agent_test';
const config = parseEnv({
  NODE_ENV: 'test',
  DATABASE_URL: testUrl,
  APP_SECRET_KEY: 'test-only-application-secret-32-chars',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  LOG_LEVEL: 'silent',
});
const agent = vi.fn<() => Promise<AgentOutput>>();
const send = vi.fn<
  () => Promise<{
    status: 'SENT' | 'FAILED' | 'UNKNOWN';
    gmailMessageId?: string;
    errorCode?: string;
  }>
>();
const exchange = vi.fn<() => Promise<GoogleIdentity>>(),
  refresh = vi.fn(),
  revoke = vi.fn().mockResolvedValue(undefined);
const authorize = vi.fn(
  (state: string, nonce: string, challenge: string) =>
    `https://accounts.google.com/auth?state=${state}&nonce=${nonce}&code_challenge=${challenge}`,
);
let d: Dependencies,
  app: ReturnType<typeof createApp>,
  userId: string,
  otherId: string,
  cookie: string,
  csrf: string,
  otherCookie: string,
  conversationId: string;
const draft = {
  recipientEmail: 'professor@example.com',
  subject: 'Extension request',
  body: 'Could I have two extra days for the assignment?',
};
function post(path: string, data: object = {}, ownCookie = cookie, ownCsrf = csrf) {
  return request(app)
    .post('/api/v1' + path)
    .set('Cookie', ownCookie)
    .set('Origin', config.FRONTEND_URL)
    .set('X-CSRF-Token', ownCsrf)
    .send(data);
}
async function proposal() {
  agent.mockResolvedValueOnce({
    responseType: 'text',
    message: 'Review',
    proposal: draft,
    results: [],
  });
  const r = await post('/chat', {
    conversationId,
    clientMessageId: randomUUID(),
    message: 'Ask professor@example.com for an extension',
  });
  expect(r.status).toBe(200);
  return r.body.data.emailPreview as { approvalId: string; draftVersion: number };
}
beforeAll(async () => {
  d = dependencies(config, {
    agent: { run: agent },
    gmail: { send },
    google: { authorize, exchange, refresh, revoke },
  });
  app = createApp(config, d);
  await d.db.$connect();
});
beforeEach(async () => {
  vi.clearAllMocks();
  agent.mockResolvedValue({
    responseType: 'clarification_required',
    message: "Could you provide your professor's email address?",
    results: [],
  });
  send.mockResolvedValue({ status: 'SENT', gmailMessageId: 'abc123' });
  await d.db.emailApproval.deleteMany();
  await d.db.message.deleteMany();
  await d.db.conversation.deleteMany();
  await d.db.session.deleteMany();
  await d.db.oAuthToken.deleteMany();
  await d.db.oAuthState.deleteMany();
  await d.db.user.deleteMany();
  const user = await d.repositories.users.upsert({
      googleSub: 'google-one',
      email: 'owner@example.com',
    }),
    other = await d.repositories.users.upsert({
      googleSub: 'google-two',
      email: 'other@example.com',
    });
  userId = user.id;
  otherId = other.id;
  const encryption = new Encryption(config.TOKEN_ENCRYPTION_KEY);
  await d.repositories.oauth.save(userId, {
    connectionId: randomUUID(),
    encryptedAccessToken: encryption.encrypt('access'),
    encryptedRefreshToken: encryption.encrypt('refresh'),
    tokenExpiresAt: new Date(Date.now() + 3600000),
    scopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ],
  });
  const token = await d.sessions.create(userId),
    otherToken = await d.sessions.create(otherId);
  cookie = `gmail_agent_session=${token}`;
  otherCookie = `gmail_agent_session=${otherToken}`;
  csrf = d.sessions.csrf(token);
  conversationId = (await d.repositories.conversations.create(userId, 'Test')).id;
});
afterAll(async () => {
  await d?.db.$disconnect();
});
describe('REST and persistence', () => {
  it('rejects malformed and oversized JSON with safe errors', async () => {
    const malformed = await request(app)
      .post('/api/v1/chat')
      .set('Content-Type', 'application/json')
      .send('{broken');
    expect(malformed.status).toBe(400);
    const oversized = await post('/chat', { message: 'x'.repeat(60000) });
    expect(oversized.status).toBe(413);
  });
  it('invalidates expired sessions', async () => {
    await d.db.session.updateMany({ where: { userId }, data: { expiresAt: new Date(0) } });
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
  it('supports retention dry run and local deletion', async () => {
    await d.db.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date(0) },
    });
    const retention = new RetentionRepository(d.db);
    expect(
      (await retention.purge(new Date(Date.now() - 86400000), false)).eligibleConversations,
    ).toBe(1);
    expect(await d.repositories.conversations.find(userId, conversationId)).not.toBeNull();
    await retention.purge(new Date(Date.now() - 86400000), true);
    expect(await d.repositories.conversations.find(userId, conversationId)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
  it('requires authentication', async () => {
    expect((await request(app).get('/api/v1/conversations')).status).toBe(401);
  });
  it('restores session and only stores hash', async () => {
    const r = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(r.body.data.user.email).toBe('owner@example.com');
    expect(r.body.data.csrfToken).toBe(csrf);
    const token = cookie.split('=')[1]!;
    expect(await d.db.session.findUnique({ where: { tokenHash: hash(token) } })).not.toBeNull();
  });
  it('blocks CSRF and unapproved origins', async () => {
    expect((await post('/conversations', {}, cookie, 'bad')).status).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/conversations')
          .set('Cookie', cookie)
          .set('Origin', 'https://evil.test')
          .set('X-CSRF-Token', csrf)
          .send({})
      ).status,
    ).toBe(403);
  });
  it('creates, lists, renames and deletes local conversations', async () => {
    const created = await post('/conversations', { title: 'New' });
    expect(created.status).toBe(201);
    const id = created.body.data.id;
    expect(
      (await request(app).get('/api/v1/conversations').set('Cookie', cookie)).body.data,
    ).toHaveLength(2);
    expect(
      (
        await request(app)
          .patch(`/api/v1/conversations/${id}`)
          .set('Cookie', cookie)
          .set('Origin', config.FRONTEND_URL)
          .set('X-CSRF-Token', csrf)
          .send({ title: 'Renamed' })
      ).body.data.title,
    ).toBe('Renamed');
    expect(
      (
        await request(app)
          .delete(`/api/v1/conversations/${id}`)
          .set('Cookie', cookie)
          .set('Origin', config.FRONTEND_URL)
          .set('X-CSRF-Token', csrf)
      ).status,
    ).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });
  it('isolates conversations across users', async () => {
    expect(
      (
        await request(app)
          .get(`/api/v1/conversations/${conversationId}/messages`)
          .set('Cookie', otherCookie)
      ).status,
    ).toBe(404);
  });
  it('rejects empty messages', async () => {
    expect(
      (await post('/chat', { conversationId, clientMessageId: randomUUID(), message: ' ' })).status,
    ).toBe(422);
  });
  it('persists clarification and never sends for missing recipient', async () => {
    const r = await post('/chat', {
      conversationId,
      clientMessageId: randomUUID(),
      message: 'Email my professor',
    });
    expect(r.body.data.responseType).toBe('clarification_required');
    expect(await d.db.message.count({ where: { conversationId } })).toBe(2);
    expect(send).not.toHaveBeenCalled();
  });
  it('prevents duplicate chat requests', async () => {
    const body = { conversationId, clientMessageId: randomUUID(), message: 'Hello' };
    expect((await post('/chat', body)).status).toBe(200);
    expect((await post('/chat', body)).status).toBe(409);
    expect(agent).toHaveBeenCalledTimes(1);
  });
  it('rejects cross-user chat', async () => {
    const token = otherCookie.split('=')[1]!;
    expect(
      (
        await post(
          '/chat',
          { conversationId, clientMessageId: randomUUID(), message: 'hello' },
          otherCookie,
          d.sessions.csrf(token),
        )
      ).status,
    ).toBe(404);
  });
  it('reports liveness and database readiness', async () => {
    expect((await request(app).get('/health')).status).toBe(200);
    expect((await request(app).get('/ready')).status).toBe(200);
  });
  it('logs out and invalidates session', async () => {
    expect((await post('/auth/logout')).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
});
describe('critical approval workflow', () => {
  it('serializes edit versus approval without sending stale revisions', async () => {
    const a = await proposal();
    const edit = request(app)
      .patch(`/api/v1/approvals/${a.approvalId}`)
      .set('Cookie', cookie)
      .set('Origin', config.FRONTEND_URL)
      .set('X-CSRF-Token', csrf)
      .send({ ...draft, body: 'Revised content', draftVersion: 1 });
    const [edited, approved] = await Promise.all([
      edit,
      post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 }),
    ]);
    expect([edited.status, approved.status].sort()).toEqual([200, 409]);
    if (approved.status === 200)
      expect(send).toHaveBeenCalledExactlyOnceWith(userId, expect.any(String), draft);
    else expect(send).not.toHaveBeenCalled();
  });
  it('cannot disconnect while sending and keeps session usable', async () => {
    const a = await proposal();
    await d.db.emailApproval.update({ where: { id: a.approvalId }, data: { status: 'SENDING' } });
    const response = await post('/auth/disconnect');
    expect(response.status).toBe(409);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(revoke).not.toHaveBeenCalled();
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(200);
  });
  it('persists FAILED when credentials fail before sending', async () => {
    const a = await proposal();
    send.mockResolvedValueOnce({ status: 'FAILED', errorCode: 'RECONNECT_REQUIRED' });
    expect(
      (await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).body.data.status,
    ).toBe('FAILED');
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).status).toBe(
      409,
    );
  });
  it('releases chat lease and persists safe error on provider failure', async () => {
    agent.mockRejectedValueOnce(new AppError('AGENT_FAILED', 'AI request failed', 502));
    expect(
      (await post('/chat', { conversationId, clientMessageId: randomUUID(), message: 'Hello' }))
        .status,
    ).toBe(502);
    expect((await d.repositories.conversations.find(userId, conversationId))?.busyUntil).toBeNull();
    expect((await d.repositories.messages.list(conversationId)).at(-1)?.messageType).toBe('ERROR');
  });
  it('composition and viewing preview never send', async () => {
    const a = await proposal();
    const r = await request(app).get(`/api/v1/approvals/${a.approvalId}`).set('Cookie', cookie);
    expect(r.body.data).toMatchObject({
      to: draft.recipientEmail,
      subject: draft.subject,
      body: draft.body,
      status: 'PENDING',
    });
    expect(send).not.toHaveBeenCalled();
  });
  it('chat approval cannot send', async () => {
    await proposal();
    await post('/chat', {
      conversationId,
      clientMessageId: randomUUID(),
      message: 'yes, approve and send it',
    });
    expect(send).not.toHaveBeenCalled();
  });
  it('reject never invokes sender', async () => {
    const a = await proposal();
    expect(
      (await post(`/approvals/${a.approvalId}/reject`, { draftVersion: 1 })).body.data.status,
    ).toBe('REJECTED');
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).status).toBe(
      409,
    );
    expect(send).not.toHaveBeenCalled();
  });
  it('explicit approval sends exact persisted content', async () => {
    const a = await proposal();
    const r = await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 });
    expect(r.body.data.status).toBe('SENT');
    expect(send).toHaveBeenCalledExactlyOnceWith(userId, expect.any(String), draft);
  });
  it('rejects replacement send content', async () => {
    const a = await proposal();
    expect(
      (await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1, body: 'evil' })).status,
    ).toBe(422);
    expect(send).not.toHaveBeenCalled();
  });
  it('claims once under concurrent approvals', async () => {
    const a = await proposal();
    const results = await Promise.all([
      post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 }),
      post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('rejects stale versions', async () => {
    const a = await proposal();
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 2 })).status).toBe(
      409,
    );
    expect(send).not.toHaveBeenCalled();
  });
  it('expires approvals before sending', async () => {
    const a = await proposal();
    await d.db.emailApproval.update({
      where: { id: a.approvalId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).status).toBe(
      409,
    );
    expect((await d.db.emailApproval.findUnique({ where: { id: a.approvalId } }))?.status).toBe(
      'EXPIRED',
    );
    expect(send).not.toHaveBeenCalled();
  });
  it('editing supersedes old draft and requires fresh approval', async () => {
    const a = await proposal();
    const r = await request(app)
      .patch(`/api/v1/approvals/${a.approvalId}`)
      .set('Cookie', cookie)
      .set('Origin', config.FRONTEND_URL)
      .set('X-CSRF-Token', csrf)
      .send({ ...draft, body: 'Shorter', draftVersion: 1 });
    expect(r.body.data.draftVersion).toBe(2);
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).status).toBe(
      409,
    );
    expect(send).not.toHaveBeenCalled();
  });
  it('natural-language revision creates new version', async () => {
    const a = await proposal();
    agent.mockResolvedValueOnce({
      responseType: 'text',
      message: 'Shortened',
      proposal: { ...draft, body: 'Shortened request' },
      results: [],
    });
    const r = await post('/chat', {
      conversationId,
      clientMessageId: randomUUID(),
      message: 'Make it shorter',
    });
    expect(r.body.data.emailPreview.draftVersion).toBe(2);
    expect((await d.db.emailApproval.findUnique({ where: { id: a.approvalId } }))?.status).toBe(
      'SUPERSEDED',
    );
  });
  it('cross-user approval cannot send', async () => {
    const a = await proposal(),
      token = otherCookie.split('=')[1]!;
    expect(
      (
        await post(
          `/approvals/${a.approvalId}/approve`,
          { draftVersion: 1 },
          otherCookie,
          d.sessions.csrf(token),
        )
      ).status,
    ).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });
  it('UNKNOWN is terminal and never automatically retried', async () => {
    const a = await proposal();
    send.mockResolvedValueOnce({ status: 'UNKNOWN', errorCode: 'TIMEOUT' });
    expect(
      (await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).body.data.status,
    ).toBe('UNKNOWN');
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).status).toBe(
      409,
    );
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('recovers stale SENDING after restart without resending', async () => {
    const a = await proposal();
    await d.db.emailApproval.update({
      where: { id: a.approvalId },
      data: { status: 'SENDING', updatedAt: new Date(Date.now() - 600000) },
    });
    expect((await d.approval.recover()).count).toBe(1);
    expect((await d.db.emailApproval.findUnique({ where: { id: a.approvalId } }))?.status).toBe(
      'UNKNOWN',
    );
    expect(send).not.toHaveBeenCalled();
  });
  it('blocks deletion during SENDING', async () => {
    const a = await proposal();
    await d.db.emailApproval.update({ where: { id: a.approvalId }, data: { status: 'SENDING' } });
    expect(
      (
        await request(app)
          .delete(`/api/v1/conversations/${conversationId}`)
          .set('Cookie', cookie)
          .set('Origin', config.FRONTEND_URL)
          .set('X-CSRF-Token', csrf)
      ).status,
    ).toBe(409);
  });
  it('disconnect revokes access, invalidates pending and sessions', async () => {
    const a = await proposal();
    expect((await post('/auth/disconnect')).status).toBe(200);
    expect(revoke).toHaveBeenCalledWith('refresh');
    expect(await d.repositories.oauth.find(userId)).toBeNull();
    expect((await d.db.emailApproval.findUnique({ where: { id: a.approvalId } }))?.status).toBe(
      'SUPERSEDED',
    );
  });
  it('rejects proposals with email-injected recipient', async () => {
    agent.mockResolvedValueOnce({
      responseType: 'text',
      message: 'Injected',
      proposal: { ...draft, recipientEmail: 'evil@example.com' },
      results: [],
    });
    expect(
      (
        await post('/chat', {
          conversationId,
          clientMessageId: randomUUID(),
          message: 'Read my unread emails',
        })
      ).status,
    ).toBe(422);
    expect(await d.db.emailApproval.count()).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
  it('changed connection prevents sending', async () => {
    const a = await proposal();
    await d.db.oAuthToken.update({ where: { userId }, data: { connectionId: randomUUID() } });
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).status).toBe(
      409,
    );
    expect(send).not.toHaveBeenCalled();
  });
  it('missing send scope prevents invocation', async () => {
    const a = await proposal();
    await d.db.oAuthToken.update({ where: { userId }, data: { scopes: [] } });
    expect((await post(`/approvals/${a.approvalId}/approve`, { draftVersion: 1 })).status).toBe(
      403,
    );
    expect(send).not.toHaveBeenCalled();
  });
});
describe('OAuth and refresh', () => {
  it('invalidates revoked credentials and pending approvals', async () => {
    const a = await proposal();
    await d.db.oAuthToken.update({ where: { userId }, data: { tokenExpiresAt: new Date(0) } });
    refresh.mockRejectedValueOnce(new AppError('RECONNECT_REQUIRED', 'Revoked', 401));
    await expect(d.credentials.access(userId, 'readonly')).rejects.toThrow('Revoked');
    expect(await d.repositories.oauth.find(userId)).toBeNull();
    expect((await d.db.emailApproval.findUnique({ where: { id: a.approvalId } }))?.status).toBe(
      'SUPERSEDED',
    );
  });
  it('executes the real createAgent runtime with a mocked OpenAI model', async () => {
    const model = vi.spyOn(ChatOpenAI.prototype, '_generate');
    model
      .mockResolvedValueOnce({
        generations: [
          {
            text: '',
            message: new AIMessage({
              content: '',
              tool_calls: [{ id: 'call_proposal', name: 'propose_email', args: draft }],
            }),
          },
        ],
      })
      .mockResolvedValueOnce({
        generations: [
          {
            text: '',
            message: new AIMessage({
              content: JSON.stringify({
                responseType: 'text',
                message: 'Please review the stored preview.',
              }),
            }),
          },
        ],
      });
    try {
      const runtime = new GmailAgent(
        { ...config, OPENAI_API_KEY: 'mock-key' },
        d.credentials,
        new GmailTools(),
      );
      const connection = (await d.repositories.oauth.find(userId))!;
      const result = await runtime.run({
        userId,
        connectionId: connection.connectionId,
        history: [{ role: 'USER', content: 'Email professor@example.com asking for an extension' }],
        timezone: 'Asia/Kolkata',
      });
      expect(result.proposal).toEqual(draft);
      expect(model).toHaveBeenCalledTimes(2);
      const exposed = JSON.stringify(model.mock.calls[0]?.[1].tools);
      expect(exposed).toContain('propose_email');
      expect(exposed).not.toContain('gmail_send_message');
      expect(send).not.toHaveBeenCalled();
    } finally {
      model.mockRestore();
    }
  });
  it('binds state to browser, validates PKCE and consumes once', async () => {
    const start = await d.auth.begin(),
      url = new URL(start.url),
      state = url.searchParams.get('state')!;
    const record = await d.db.oAuthState.findUniqueOrThrow({ where: { stateHash: hash(state) } });
    const encryption = new Encryption(config.TOKEN_ENCRYPTION_KEY),
      verifier = encryption.decrypt(record.encryptedPkceVerifier);
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(
      url.searchParams.get('code_challenge'),
    );
    await expect(d.auth.callback('code', state, 'wrong-browser')).rejects.toThrow();
    exchange.mockResolvedValueOnce({
      googleSub: 'google-one',
      email: 'owner@example.com',
      accessToken: 'new-access',
      expiresAt: new Date(Date.now() + 3600000),
      scopes: [
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/gmail.readonly',
      ],
    });
    await d.auth.callback('code', state, start.binding);
    expect(exchange).toHaveBeenCalledWith('code', verifier, record.nonce);
    await expect(d.auth.callback('code', state, start.binding)).rejects.toThrow();
    expect(
      encryption.decrypt((await d.repositories.oauth.find(userId))!.encryptedRefreshToken!),
    ).toBe('refresh');
  });
  it('refreshes expired credentials and preserves refresh token', async () => {
    await d.db.oAuthToken.update({ where: { userId }, data: { tokenExpiresAt: new Date(0) } });
    refresh.mockResolvedValueOnce({
      accessToken: 'new-access',
      expiresAt: new Date(Date.now() + 3600000),
    });
    expect(await d.credentials.access(userId, 'readonly')).toBe('new-access');
    expect(refresh).toHaveBeenCalledWith('refresh');
  });
  it('isolates other user credentials', async () => {
    await expect(d.credentials.access(otherId, 'readonly')).rejects.toThrow('disconnected');
  });
});
