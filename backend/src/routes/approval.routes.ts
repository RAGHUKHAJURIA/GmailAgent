import { Router } from 'express';
import type { ApprovalController } from '../controllers/approval.controller.js';
import { validate, validateParams } from '../middleware/validate.middleware.js';
import { versionSchema, revisionSchema } from '../schemas/requests.js';
export function approvalRoutes(c: ApprovalController) {
  const r = Router();
  r.get('/:approvalId', validateParams, c.get);
  r.post('/:approvalId/approve', validateParams, validate(versionSchema), c.approve);
  r.post('/:approvalId/reject', validateParams, validate(versionSchema), c.reject);
  r.patch('/:approvalId', validateParams, validate(revisionSchema), c.edit);
  return r;
}
