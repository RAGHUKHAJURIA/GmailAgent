import { randomBytes } from 'node:crypto';
import { readFile, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
const rootFile = path.join(root, '.env');
if (!(await exists(rootFile)))
  await writeFile(
    rootFile,
    `POSTGRES_DB=gmail_agent\nPOSTGRES_USER=gmail_user\nPOSTGRES_PASSWORD=${randomBytes(24).toString('hex')}\nPOSTGRES_PORT=5432\n`,
    { flag: 'wx' },
  );
const vars = Object.fromEntries(
  (await readFile(rootFile, 'utf8'))
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => {
      const i = line.indexOf('=');
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
const backend = path.join(root, 'backend', '.env');
if (!(await exists(backend))) {
  let text = await readFile(path.join(root, 'backend', '.env.example'), 'utf8');
  text = text
    .replace(
      /^DATABASE_URL=.*$/m,
      `DATABASE_URL=postgresql://${encodeURIComponent(vars.POSTGRES_USER)}:${encodeURIComponent(vars.POSTGRES_PASSWORD)}@localhost:${vars.POSTGRES_PORT}/${vars.POSTGRES_DB}?schema=public`,
    )
    .replace(/^APP_SECRET_KEY=$/m, `APP_SECRET_KEY=${randomBytes(32).toString('base64url')}`)
    .replace(
      /^TOKEN_ENCRYPTION_KEY=$/m,
      `TOKEN_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`,
    );
  await writeFile(backend, text, { flag: 'wx' });
}
const frontend = path.join(root, 'frontend', '.env');
if (!(await exists(frontend)))
  await writeFile(frontend, await readFile(path.join(root, 'frontend', '.env.example'), 'utf8'), {
    flag: 'wx',
  });
console.log(
  'Local environment files are ready. Existing files were preserved. Add your Google and OpenAI credentials to backend/.env.',
);
