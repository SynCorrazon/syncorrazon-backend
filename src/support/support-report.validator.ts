import Joi from 'joi';
import { SUPPORT_REPORT_CATEGORIES, SUPPORT_REPORT_STATUSES } from './support-report.types.js';

export const createSupportReportSchema = Joi.object({
  category: Joi.string()
    .valid(...SUPPORT_REPORT_CATEGORIES)
    .required(),
  description: Joi.string().trim().min(20).max(2000).required(),
  pagePath: Joi.string()
    .max(160)
    .pattern(/^\/[A-Za-z0-9/_-]*$/)
    .optional(),
  roomCode: Joi.string()
    .length(6)
    .alphanum()
    .uppercase()
    .optional(),
});

export const supportReportReferenceSchema = Joi.object({
  reference: Joi.string()
    .pattern(/^SC-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/)
    .required(),
});

export const supportReportAdminQuerySchema = Joi.object({
  search: Joi.string().trim().max(160).optional(),
  category: Joi.string().valid(...SUPPORT_REPORT_CATEGORIES).optional(),
  status: Joi.string().valid(...SUPPORT_REPORT_STATUSES).optional(),
  userId: Joi.string().trim().max(128).optional(),
});

export const updateSupportReportStatusSchema = Joi.object({
  status: Joi.string().valid(...SUPPORT_REPORT_STATUSES).required(),
});

export const createSupportReportNoteSchema = Joi.object({
  note: Joi.string().trim().min(1).max(2000).required(),
});