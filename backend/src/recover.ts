import { parseEnv } from './config/env.js';
import { dependencies } from './config/dependencies.js';
const d = dependencies(parseEnv(process.env));
try {
  console.log(await d.approval.recover());
} finally {
  await d.db.$disconnect();
}
