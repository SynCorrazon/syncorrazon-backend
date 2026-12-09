import type { NextFunction, Request, Response, Router } from 'express';
import { NotFoundError } from '../core/errors/custom-errors.js';
import { authMiddleware, requireAdmin } from '../core/middleware/auth.js';
import { validate } from '../core/middleware/validate.js';
import { SupportReportsRepository } from './support-reports.repo.js';
import {
  createSupportReportSchema,
  supportReportReferenceSchema,
  supportReportAdminQuerySchema,
  updateSupportReportStatusSchema,
  createSupportReportNoteSchema,
} from './support-report.validator.js';
import type { CreateSupportReportInput, SupportReportStatus } from './support-report.types.js';

export class SupportReportsController {
  constructor(private readonly repository: SupportReportsRepository) {}

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const receipt = await this.repository.create(req.user!.uid, req.body as CreateSupportReportInput);
      res.status(201).json({ success: true, data: receipt });
    } catch (error) { next(error); }
  }

  async getByReference(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const receipt = await this.repository.findByReferenceForUser(String(req.params.reference).toUpperCase(), req.user!.uid);
      if (!receipt) throw new NotFoundError('Support report not found');
      res.json({ success: true, data: receipt });
    } catch (error) { next(error); }
  }

  async getMine(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reports = await this.repository.findAllForUser(req.user!.uid);
      res.json({ success: true, data: reports });
    } catch (error) { next(error); }
  }

  async listAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reports = await this.repository.listForAdmin(req.query as any);
      res.json({ success: true, data: reports });
    } catch (error) { next(error); }
  }

  async getAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const report = await this.repository.findForAdmin(String(req.params.reference).toUpperCase());
      if (!report) throw new NotFoundError('Support report not found');
      res.json({ success: true, data: report });
    } catch (error) { next(error); }
  }

  async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const report = await this.repository.updateStatus(String(req.params.reference).toUpperCase(), (req.body as { status: SupportReportStatus }).status);
      if (!report) throw new NotFoundError('Support report not found');
      res.json({ success: true, data: { reference: report.reference, status: report.status, updatedAt: report.updatedAt } });
    } catch (error) { next(error); }
  }

  async addNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const notes = await this.repository.addNote(
        String(req.params.reference).toUpperCase(),
        (req.body as { note: string }).note,
        req.user!.uid,
        req.user!.email
      );
      if (!notes) throw new NotFoundError('Support report not found');
      res.status(201).json({ success: true, data: { notes } });
    } catch (error) { next(error); }
  }
}

export function registerSupportReportRoutes(router: Router, controller: SupportReportsController): void {
  router.post('/', authMiddleware, validate({ body: createSupportReportSchema }), controller.create.bind(controller));
  router.get('/mine', authMiddleware, controller.getMine.bind(controller));

  // Admin endpoints are protected server-side by a verified Firebase custom claim.
  router.get('/admin', authMiddleware, requireAdmin, validate({ query: supportReportAdminQuerySchema }), controller.listAdmin.bind(controller));
  router.get('/admin/:reference', authMiddleware, requireAdmin, validate({ params: supportReportReferenceSchema }), controller.getAdmin.bind(controller));
  router.patch('/admin/:reference/status', authMiddleware, requireAdmin, validate({ params: supportReportReferenceSchema, body: updateSupportReportStatusSchema }), controller.updateStatus.bind(controller));
  router.post('/admin/:reference/notes', authMiddleware, requireAdmin, validate({ params: supportReportReferenceSchema, body: createSupportReportNoteSchema }), controller.addNote.bind(controller));

  router.get('/:reference', authMiddleware, validate({ params: supportReportReferenceSchema }), controller.getByReference.bind(controller));
}