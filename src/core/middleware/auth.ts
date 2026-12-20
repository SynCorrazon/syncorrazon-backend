import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/custom-errors.js';
import { auth } from '../../config/firebase.js';
import { ForbiddenError } from '../errors/custom-errors.js';
import { plansService, sessionsService } from '../../sessions/sessions.container.js';
import type { Entitlements } from '../../plans/plans.config.js';

async function identify(req: Request): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthorizedError('No token provided');
  }

  const token = authHeader.split(' ')[1];

  if (!token) {
    throw new UnauthorizedError('Invalid token format');
  }

  const decodedToken = await auth.verifyIdToken(token);

  // Attach decoded user to request
  req.user = {
    uid: decodedToken.uid,
    email: decodedToken.email,
    name: decodedToken.name,
    picture: decodedToken.picture,
    admin: decodedToken.admin === true,
  };
}

function rethrowAsUnauthorized(error: unknown, next: NextFunction): void {
  // Typed errors (401 session errors, etc.) keep their code; anything else is a bad token.
  if (error instanceof UnauthorizedError || (error as { statusCode?: number })?.statusCode) {
    next(error);
  } else {
    next(new UnauthorizedError('Invalid or expired token'));
  }
}

/**
 * Verifies the Firebase ID token only. Use for the endpoints a device calls
 * BEFORE it owns a session (claiming one, asking to switch devices).
 */
export async function authenticateToken(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await identify(req);
    next();
  } catch (error) {
    rethrowAsUnauthorized(error, next);
  }
}

/**
 * Verifies the Firebase ID token AND that the request comes from this account's
 * active device session (X-Session-Id header). This is the default for protected routes.
 */
export async function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await identify(req);
    const sessionId = req.header('x-session-id') || undefined;
    await sessionsService.validate(req.user!.uid, sessionId);
    if (sessionId) req.user!.sessionId = sessionId;
    next();
  } catch (error) {
    rethrowAsUnauthorized(error, next);
  }
}

/**
 * Gate a route on what the user's plan allows rather than on a plan name.
 * Must be mounted after authMiddleware. Boolean/numeric entitlements both work:
 * pass a predicate for anything beyond "is it truthy".
 */
export function requireEntitlement<K extends keyof Entitlements>(
  key: K,
  allows: (value: Entitlements[K]) => boolean = (value) => Boolean(value)
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError('No token provided');
      const entitlements = await plansService.getEntitlements(req.user.uid);
      if (!allows(entitlements[key])) {
        throw new ForbiddenError('Your current plan does not include this feature');
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Must be mounted after authMiddleware. The role comes only from a verified
 * Firebase ID token; client-side route guards are never an authorization boundary. */
export function requireAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (req.user?.admin !== true) {
    next(new ForbiddenError('Administrator access required'));
    return;
  }
  next();
}
