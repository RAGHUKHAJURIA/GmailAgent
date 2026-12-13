import { parseEnv } from './config/env.js';
import { createDatabase } from './config/database.js';
import { RetentionRepository } from './repositories/retention.repository.js';
const days = Number(process.argv.find((arg) => arg.startsWith('--days='))?.split('=')[1] ?? 90);
if (!Number.isInteger(days) || days < 1) throw new Error('Use --days=<positive integer>');
const db = createDatabase(parseEnv(process.env).DATABASE_URL);
try {
  console.log(
    await new RetentionRepository(db).purge(
      new Date(Date.now() - days * 86400000),
      process.argv.includes('--apply'),
    ),
  );
} finally {
  await db.$disconnect();
}
