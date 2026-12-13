const json = (schema: unknown) => ({ 'application/json': { schema } });
const object = { type: 'object' };
const version = {
  type: 'object',
  additionalProperties: false,
  required: ['draftVersion'],
  properties: { draftVersion: { type: 'integer', minimum: 1 } },
};
const draft = {
  type: 'object',
  additionalProperties: false,
  required: ['draftVersion', 'recipientEmail', 'subject', 'body'],
  properties: {
    draftVersion: { type: 'integer', minimum: 1 },
    recipientEmail: { type: 'string', format: 'email' },
    subject: { type: 'string', maxLength: 200 },
    body: { type: 'string', maxLength: 20000 },
  },
};
const paths: Record<string, Record<string, unknown>> = {};
function endpoint(
  path: string,
  method: string,
  summary: string,
  body?: unknown,
  publicRoute = false,
) {
  const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({
    in: 'path',
    name: m[1],
    required: true,
    schema: { type: 'string', format: 'uuid' },
  }));
  paths[path] ??= {};
  paths[path][method] = {
    summary,
    security: publicRoute ? [] : [{ session: [] }],
    parameters: [
      ...params,
      ...(!publicRoute && method !== 'get'
        ? [
            { in: 'header', name: 'X-CSRF-Token', required: true, schema: { type: 'string' } },
            { in: 'header', name: 'Origin', required: true, schema: { type: 'string' } },
          ]
        : []),
    ],
    ...(body ? { requestBody: { required: true, content: json(body) } } : {}),
    responses: {
      '200': { description: 'Success envelope: {success:true,data}', content: json(object) },
      '201': { description: 'Created' },
      '302': { description: 'OAuth redirect' },
      '401': { description: 'Session expired' },
      '403': { description: 'CSRF or permission denied' },
      '404': { description: 'Not found or not owned' },
      '409': { description: 'Stale, duplicate, expired or invalid workflow state' },
      '422': { description: 'Invalid request' },
      '429': { description: 'Rate limit' },
      '502': { description: 'External integration failure' },
      '503': { description: 'Unavailable' },
    },
  };
}
endpoint('/health', 'get', 'Liveness', undefined, true);
endpoint('/ready', 'get', 'Database readiness', undefined, true);
for (const path of ['google', 'google/callback'])
  endpoint(`/api/v1/auth/${path}`, 'get', 'Google OAuth redirect', undefined, true);
endpoint('/api/v1/auth/me', 'get', 'Current identity and CSRF token');
for (const path of ['logout', 'disconnect']) endpoint(`/api/v1/auth/${path}`, 'post', path);
endpoint('/api/v1/conversations', 'get', 'List own conversations');
endpoint('/api/v1/conversations', 'post', 'Create conversation', {
  type: 'object',
  properties: { title: { type: 'string', maxLength: 100 } },
});
for (const method of ['get', 'delete', 'patch'])
  endpoint(
    '/api/v1/conversations/{conversationId}',
    method,
    `${method} own conversation`,
    method === 'patch'
      ? {
          type: 'object',
          required: ['title'],
          properties: { title: { type: 'string', maxLength: 100 } },
        }
      : undefined,
  );
endpoint(
  '/api/v1/conversations/{conversationId}/messages',
  'get',
  'Messages and current approval states',
);
endpoint('/api/v1/chat', 'post', 'Conversational reading or email proposal', {
  type: 'object',
  additionalProperties: false,
  required: ['conversationId', 'clientMessageId', 'message'],
  properties: {
    conversationId: { type: 'string', format: 'uuid' },
    clientMessageId: { type: 'string', format: 'uuid' },
    message: { type: 'string', minLength: 1, maxLength: 8000 },
    timezone: {
      type: 'string',
      description: 'Optional IANA timezone; defaults to server DEFAULT_TIMEZONE',
    },
  },
});
endpoint('/api/v1/approvals/{approvalId}', 'get', 'Exact stored preview');
endpoint('/api/v1/approvals/{approvalId}', 'patch', 'Create revised approval', draft);
for (const action of ['approve', 'reject'])
  endpoint(`/api/v1/approvals/{approvalId}/${action}`, 'post', action, version);
export const openapi = {
  openapi: '3.0.3',
  info: { title: 'Gmail AI Agent', version: '1.0.0' },
  components: {
    securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'gmail_agent_session' } },
  },
  paths,
};
