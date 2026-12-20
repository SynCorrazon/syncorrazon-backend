import { Router } from 'express';
import { sessionsService } from './sessions.container.js';
import { registerSessionRoutes, SessionsController } from './sessions.controller.js';

export function createSessionsRouter(): Router {
  const router = Router();
  registerSessionRoutes(router, new SessionsController(sessionsService));
  return router;
}
