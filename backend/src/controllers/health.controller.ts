import type { Request, Response } from 'express';
import type { TransactionRepository } from '../repositories/base.js';
import { ok } from '../utils/response.js';
import { AppError } from '../errors/app.error.js';
export class HealthController {
  constructor(private repo: TransactionRepository) {}
  live = (_req: Request, res: Response) => ok(res, { status: 'ok' });
  ready = async (_req: Request, res: Response) => {
    try {
      await this.repo.ready();
      ok(res, { status: 'ready' });
    } catch {
      throw new AppError('DATABASE_UNAVAILABLE', 'Database is unavailable', 503);
    }
  };
}
