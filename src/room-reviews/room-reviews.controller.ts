import type { NextFunction, Request, Response, Router } from 'express';
import { authMiddleware } from '../core/middleware/auth.js';
import { validate } from '../core/middleware/validate.js';
import type { RoomReviewsRepository } from './room-reviews.repo.js';
import type { CreateRoomReviewInput, ReviewReminderInterval } from './room-review.types.js';
import { createRoomReviewSchema, updateRoomReviewReminderSchema } from './room-review.validator.js';

export class RoomReviewsController {
  constructor(private readonly repository: RoomReviewsRepository) {}

  async getReminder(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const status = await this.repository.getReminderStatus(_req.user!.uid);
      res.json({ success: true, data: status });
    } catch (error) {
      next(error);
    }
  }

  async createReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const review = await this.repository.createReview(
        req.user!.uid,
        req.body as CreateRoomReviewInput
      );
      res.status(201).json({ success: true, data: review });
    } catch (error) {
      next(error);
    }
  }

  async setReminder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { remindInDays } = req.body as { remindInDays: ReviewReminderInterval };
      const reminder = await this.repository.setReminder(req.user!.uid, remindInDays);
      res.json({ success: true, data: reminder });
    } catch (error) {
      next(error);
    }
  }
}

export function registerRoomReviewRoutes(router: Router, controller: RoomReviewsController): void {
  router.get('/reminder', authMiddleware, controller.getReminder.bind(controller));
  router.post(
    '/',
    authMiddleware,
    validate({ body: createRoomReviewSchema }),
    controller.createReview.bind(controller)
  );
  router.post(
    '/reminder',
    authMiddleware,
    validate({ body: updateRoomReviewReminderSchema }),
    controller.setReminder.bind(controller)
  );
}
