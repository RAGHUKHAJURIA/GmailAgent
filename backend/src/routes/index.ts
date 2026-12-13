import { Router } from 'express';
import type { Dependencies } from '../config/dependencies.js';
import type { Config } from '../config/env.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { csrf } from '../middleware/csrf.middleware.js';
import { userLimit } from '../middleware/rate-limit.middleware.js';
import { authRoutes } from './auth.routes.js';
import { conversationRoutes } from './conversation.routes.js';
import { approvalRoutes } from './approval.routes.js';
import { chatRoutes } from './chat.routes.js';
export function routes(d: Dependencies, config: Config) {
  const r = Router(),
    auth = authenticate(d.sessions, config.SESSION_COOKIE_NAME),
    protect = csrf(config.FRONTEND_URL);
  r.use('/auth', authRoutes(d.controllers.auth, auth, protect));
  r.use(auth, protect, userLimit(120));
  r.use('/conversations', conversationRoutes(d.controllers.conversation));
  r.use('/approvals', approvalRoutes(d.controllers.approval));
  r.use('/chat', chatRoutes(d.controllers.chat));
  return r;
}
