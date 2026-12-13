import { Router } from 'express';
import type { ChatController } from '../controllers/chat.controller.js';
import { validate } from '../middleware/validate.middleware.js';
import { chatSchema } from '../schemas/requests.js';
import { userLimit } from '../middleware/rate-limit.middleware.js';
export function chatRoutes(c: ChatController) {
  const r = Router();
  r.post('/', userLimit(15), validate(chatSchema), c.send);
  return r;
}
