import type { Request, Response } from 'express';
import type { ChatService } from '../services/chat.service.js';
import { ok } from '../utils/response.js';
export class ChatController {
  constructor(private service: ChatService) {}
  send = async (req: Request, res: Response) =>
    ok(res, await this.service.chat(req.auth!.user.id, req.body));
}
