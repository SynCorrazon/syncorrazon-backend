import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/custom-errors.js';
import { auth } from '../../config/firebase.js';
import { ForbiddenError } from '../errors/custom-errors.js';

export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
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

    next();
  } catch (error: any) {
    if (error instanceof UnauthorizedError) {
      next(error);
    } else {
      next(new UnauthorizedError('Invalid or expired token'));
    }
  }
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