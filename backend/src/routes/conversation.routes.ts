import { Router } from 'express';
import type { ConversationController } from '../controllers/conversation.controller.js';
import { validate, validateParams } from '../middleware/validate.middleware.js';
import { conversationSchema } from '../schemas/requests.js';
export function conversationRoutes(c: ConversationController) {
  const r = Router();
  r.post('/', validate(conversationSchema.partial()), c.create);
  r.get('/', c.list);
  r.get('/:conversationId', validateParams, c.get);
  r.get('/:conversationId/messages', validateParams, c.history);
  r.patch('/:conversationId', validateParams, validate(conversationSchema), c.rename);
  r.delete('/:conversationId', validateParams, c.remove);
  return r;
}
