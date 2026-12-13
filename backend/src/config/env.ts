import 'dotenv/config';
// Private Gmail data must not leave via tracing, even if inherited shell settings enable it.
process.env.LANGSMITH_TRACING = 'false';
process.env.LANGCHAIN_TRACING = 'false';
process.env.LANGCHAIN_TRACING_V2 = 'false';
import { z } from 'zod';
const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(8000),
    APP_NAME: z.string().default('Gmail AI Agent'),
    BACKEND_URL: z.url().default('http://localhost:8000'),
    FRONTEND_URL: z.url().default('http://localhost:5173'),
    DATABASE_URL: z.url(),
    GOOGLE_CLIENT_ID: z.string().default(''),
    GOOGLE_CLIENT_SECRET: z.string().default(''),
    GOOGLE_REDIRECT_URI: z.url().default('http://localhost:8000/api/v1/auth/google/callback'),
    LLM_PROVIDER: z.enum(['google', 'openai']).default('google'),
    GEMINI_API_KEY: z.string().default(''),
    GEMINI_MODEL: z.string().default('gemini-4-hydrogen'),
    OPENAI_API_KEY: z.string().default(''),
    OPENAI_MODEL: z.string().default('gpt-4.1-mini'),
    APP_SECRET_KEY: z.string().min(32),
    TOKEN_ENCRYPTION_KEY: z
      .string()
      .refine(
        (v) => Buffer.from(v, 'base64').length === 32,
        'Must encode exactly 32 bytes as base64',
      ),
    SESSION_COOKIE_NAME: z.string().default('gmail_agent_session'),
    SESSION_COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    SESSION_EXPIRE_HOURS: z.coerce.number().positive().max(720).default(24),
    APPROVAL_EXPIRY_MINUTES: z.coerce.number().positive().max(1440).default(30),
    MAX_EMAIL_RESULTS: z.coerce.number().int().min(1).max(20).default(10),
    DEFAULT_TIMEZONE: z
      .string()
      .default('Asia/Kolkata')
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }, 'Invalid timezone'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
    LANGSMITH_TRACING: z.literal('false').default('false'),
  })
  .superRefine((v, ctx) => {
    if (
      v.NODE_ENV === 'production' &&
      (!v.SESSION_COOKIE_SECURE ||
        !v.FRONTEND_URL.startsWith('https:') ||
        !v.BACKEND_URL.startsWith('https:'))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Production requires HTTPS URLs and secure cookies',
      });
  });
export function parseEnv(input: NodeJS.ProcessEnv) {
  const r = schema.safeParse(input);
  if (!r.success)
    throw new Error(
      `Invalid environment: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  return r.data;
}
export type Config = z.infer<typeof schema>;
