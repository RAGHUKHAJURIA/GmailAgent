import type { Request, Response } from 'express';
import type { ConversationService } from '../services/conversation.service.js';
import { ok } from '../utils/response.js';
export class ConversationController {
  constructor(private service: ConversationService) {}
  create = async (req: Request, res: Response) =>
    ok(
      res,
      await this.service.create(req.auth!.user.id, req.body.title as string | undefined),
      201,
    );
  list = async (req: Request, res: Response) => ok(res, await this.service.list(req.auth!.user.id));
  get = async (req: Request, res: Response) =>
    ok(res, await this.service.get(req.auth!.user.id, String(req.params.conversationId)));
  history = async (req: Request, res: Response) =>
    ok(res, await this.service.history(req.auth!.user.id, String(req.params.conversationId)));
  rename = async (req: Request, res: Response) =>
    ok(
      res,
      await this.service.rename(
        req.auth!.user.id,
        String(req.params.conversationId),
        req.body.title as string,
      ),
    );
  remove = async (req: Request, res: Response) =>
    ok(res, await this.service.remove(req.auth!.user.id, String(req.params.conversationId)));
}
