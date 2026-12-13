import type { Request, Response } from 'express';
import type { ApprovalService } from '../services/approval.service.js';
import { ok } from '../utils/response.js';
export class ApprovalController {
  constructor(private service: ApprovalService) {}
  get = async (req: Request, res: Response) =>
    ok(res, await this.service.get(req.auth!.user.id, String(req.params.approvalId)));
  approve = async (req: Request, res: Response) =>
    ok(
      res,
      await this.service.approve(
        req.auth!.user.id,
        String(req.params.approvalId),
        req.body.draftVersion as number,
      ),
    );
  reject = async (req: Request, res: Response) =>
    ok(
      res,
      await this.service.reject(
        req.auth!.user.id,
        String(req.params.approvalId),
        req.body.draftVersion as number,
      ),
    );
  edit = async (req: Request, res: Response) => {
    const { draftVersion, ...draft } = req.body;
    ok(
      res,
      await this.service.edit(
        req.auth!.user.id,
        String(req.params.approvalId),
        draftVersion as number,
        draft,
      ),
    );
  };
}
