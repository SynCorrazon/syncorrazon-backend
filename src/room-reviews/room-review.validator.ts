import Joi from 'joi';

export const createRoomReviewSchema = Joi.object({
  roomId: Joi.string().trim().min(1).max(128).required(),
  rating: Joi.number().integer().min(1).max(5).required(),
  comment: Joi.string().trim().max(1000).allow('').optional(),
});

export const updateRoomReviewReminderSchema = Joi.object({
  remindInDays: Joi.number().valid(7, 30).required(),
});
