import { Router } from 'express';
import { RoomReviewsController, registerRoomReviewRoutes } from './room-reviews.controller.js';
import { RoomReviewsRepository } from './room-reviews.repo.js';

export function createRoomReviewsRouter(): Router {
  const router = Router();
  const controller = new RoomReviewsController(new RoomReviewsRepository());
  registerRoomReviewRoutes(router, controller);
  return router;
}
