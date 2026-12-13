import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import type { AuthService } from './auth.service.js';
import { auth } from '../config/firebase.js';
import { BadRequestError, UnauthorizedError } from '../core/errors/custom-errors.js';
import type { PasswordResetService } from './password-reset/password-reset.service.js';

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly passwordResetService: PasswordResetService
  ) {}

  async requestPasswordReset(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new BadRequestError('Enter a valid email address.');
      }

      await this.passwordResetService.requestPasswordReset(email);
      // Do not disclose whether an account exists for the supplied address.
      res.status(200).json({
        success: true,
        message: 'If an account exists for that email, a password reset link will be sent shortly.',
      });
    } catch (err) {
      next(err);
    }
  }

  async signupOrLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { idToken } = req.body;

      if (!idToken) {
        throw new BadRequestError('ID token required');
      }

      const user = await this.authService.authenticate(idToken);

      res.json({
        success: true,
        user,
      });
    } catch (err) {
      next(err);
    }
  }

  async getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = req.headers.authorization?.split(' ')[1];

      if (!token) {
        throw new UnauthorizedError('No token provided');
      }

      const decoded = await auth.verifyIdToken(token);
      const user = await this.authService.getProfile(decoded.uid);

      res.json({
        success: true,
        user,
      });
    } catch (err) {
      next(err);
    }
  }
}

export function registerAuthRoutes(router: Router, authController: AuthController): void {
  router.post('/', authController.signupOrLogin.bind(authController));
  router.post('/password-reset/request', authController.requestPasswordReset.bind(authController));

  router.get('/me', authController.getProfile.bind(authController));
}
