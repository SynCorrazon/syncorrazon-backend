import type { NextFunction, Request, Response, Router } from 'express';
import { NotFoundError } from '../core/errors/custom-errors.js';
import { authMiddleware } from '../core/middleware/auth.js';
import { validate } from '../core/middleware/validate.js';
import { SupportReportsRepository } from './support-reports.repo.js';
import {
  createSupportReportSchema,
  supportReportReferenceSchema,
} from './support-report.validator.js';
import type { CreateSupportReportInput } from './support-report.types.js';

export class SupportReportsController {
  constructor(private readonly repository: SupportReportsRepository) {}

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const receipt = await this.repository.create(
        req.user!.uid,
        req.body as CreateSupportReportInput
      );
      res.status(201).json({ success: true, data: receipt });
    } catch (error) {
      next(error);
    }
  }

  async getByReference(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const receipt = await this.repository.findByReferenceForUser(
        String(req.params.reference).toUpperCase(),
        req.user!.uid
      );
      if (!receipt) throw new NotFoundError('Support report not found');
      res.json({ success: true, data: receipt });
    } catch (error) {
      next(error);
    }
  }
}

export function registerSupportReportRoutes(
  router: Router,
  controller: SupportReportsController
): void {
  router.post(
    '/',
    authMiddleware,
    validate({ body: createSupportReportSchema }),
    controller.create.bind(controller)
  );
  router.get(
    '/:reference',
    authMiddleware,
    validate({ params: supportReportReferenceSchema }),
    controller.getByReference.bind(controller)
  );
}
