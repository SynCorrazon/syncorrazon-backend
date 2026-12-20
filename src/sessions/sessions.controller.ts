import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { Router } from 'express';
import { authenticateToken, authMiddleware } from '../core/middleware/auth.js';
import { validate } from '../core/middleware/validate.js';
import type { SessionsService } from './sessions.service.js';
import {
  claimSessionSchema,
  takeoverParamsSchema,
  takeoverRequestSchema,
  takeoverRespondSchema,
} from './sessions.validator.js';

export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  claim = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.sessions.claim(req.user!.uid, req.body);
      res.status(result.status === 'created' ? 201 : 200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  };

  requestTakeover = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const takeover = await this.sessions.requestTakeover(req.user!.uid, req.body.deviceLabel);
      res.status(takeover.status === 'approved' ? 201 : 202).json({ success: true, takeover });
    } catch (error) {
      next(error);
    }
  };

  getTakeover = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const takeover = await this.sessions.getTakeover(req.user!.uid, String(req.params.requestId));
      res.json({ success: true, takeover });
    } catch (error) {
      next(error);
    }
  };

  cancelTakeover = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const takeover = await this.sessions.cancelTakeover(req.user!.uid, String(req.params.requestId));
      res.json({ success: true, takeover });
    } catch (error) {
      next(error);
    }
  };

  respond = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const takeover = await this.sessions.respondToTakeover(
        req.user!.uid,
        req.user!.sessionId,
        String(req.params.requestId),
        req.body.approve
      );
      res.json({ success: true, takeover });
    } catch (error) {
      next(error);
    }
  };

  heartbeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.sessions.heartbeat(req.user!.uid, req.user!.sessionId);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  };

  end = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.sessions.endSession(req.user!.uid, req.user!.sessionId);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  };
}

export function registerSessionRoutes(router: Router, controller: SessionsController): void {
  const limiter = (limit: number) =>
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { success: false, message: 'Too many requests. Please try again later.' },
    });

  // Claiming and switching happen before the device has a session, so they only need a valid Firebase token.
  router.post('/', limiter(120), authenticateToken, validate({ body: claimSessionSchema }), controller.claim);
  router.post(
    '/takeover',
    limiter(30),
    authenticateToken,
    validate({ body: takeoverRequestSchema }),
    controller.requestTakeover
  );
  router.get(
    '/takeover/:requestId',
    authenticateToken,
    validate({ params: takeoverParamsSchema }),
    controller.getTakeover
  );

  router.delete(
    '/takeover/:requestId',
    authenticateToken,
    validate({ params: takeoverParamsSchema }),
    controller.cancelTakeover
  );

  // Everything below is the signed-in device speaking for itself.
  router.post(
    '/takeover/:requestId/respond',
    authMiddleware,
    validate({ params: takeoverParamsSchema, body: takeoverRespondSchema }),
    controller.respond
  );
  router.post('/heartbeat', authMiddleware, controller.heartbeat);
  router.delete('/current', authMiddleware, controller.end);
}
