import { Router } from 'express';
import { SupportReportsController, registerSupportReportRoutes } from './support-reports.controller.js';
import { SupportReportsRepository } from './support-reports.repo.js';

export function createSupportReportsRouter(): Router {
  const router = Router();
  const controller = new SupportReportsController(new SupportReportsRepository());
  registerSupportReportRoutes(router, controller);
  return router;
}
