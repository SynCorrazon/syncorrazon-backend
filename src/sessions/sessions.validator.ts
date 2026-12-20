import Joi from 'joi';

export const claimSessionSchema = Joi.object({
  deviceLabel: Joi.string().max(120).allow('').optional(),
  sessionId: Joi.string().max(128).allow('').optional(),
});

export const takeoverRequestSchema = Joi.object({
  deviceLabel: Joi.string().max(120).allow('').optional(),
});

export const takeoverParamsSchema = Joi.object({
  requestId: Joi.string().max(64).required(),
});

export const takeoverRespondSchema = Joi.object({
  approve: Joi.boolean().required(),
});
