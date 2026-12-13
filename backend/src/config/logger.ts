import pino from 'pino';
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: [
    'req.headers',
    'authorization',
    'cookie',
    'access_token',
    'refresh_token',
    'body',
    'content',
    'apiKey',
  ],
});
