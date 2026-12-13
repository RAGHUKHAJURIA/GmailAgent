import type { User } from '../generated/prisma/client.js';
declare global {
  namespace Express {
    interface Request {
      requestId: string;
      auth?: { user: User; sessionId: string; csrfToken: string };
    }
  }
}
export {};
