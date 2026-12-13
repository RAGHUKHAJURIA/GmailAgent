import { parseEnv } from './config/env.js';
import { dependencies } from './config/dependencies.js';
import { createApp } from './app.js';
import { logger } from './config/logger.js';
const config = parseEnv(process.env),
  d = dependencies(config);
await d.db.$connect();
await d.approval.recover();
const server = createApp(config, d).listen(config.PORT, () =>
  logger.info({ port: config.PORT }, 'Gmail AI Agent listening'),
);
server.requestTimeout = 75000;
const recovery = setInterval(() => {
  void d.approval.recover().catch(() => logger.error('Approval recovery failed'));
}, 60000).unref();
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    clearInterval(recovery);
    server.close(() => {
      void d.db.$disconnect().then(() => process.exit(0));
    });
  });
