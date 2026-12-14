import { Router } from 'express';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

import { registerAuthRoutes } from './auth.controller.js';
import { AuthRepository } from './auth.repo.js';
import { ResendPasswordResetAdapter } from './password-reset/resend-password-reset.adapter.js';
import { PasswordResetService } from './password-reset/password-reset.service.js';
import { config } from '../config/env.js';
import rateLimit from 'express-rate-limit';

export function createAuthRouter() {
  const router = Router();

  const authRepository = new AuthRepository();
  const authService = new AuthService(authRepository);
  const emailProvider = new ResendPasswordResetAdapter(config.resendApiKey, config.emailFrom);
  const passwordResetService = new PasswordResetService(emailProvider, config.frontendUrl);
  const authController = new AuthController(authService, passwordResetService);

  const passwordResetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many password reset requests. Please try again later.',
    },
  });

  router.post(
    '/password-reset/request',
    passwordResetLimiter,
    authController.requestPasswordReset.bind(authController)
  );
  registerAuthRoutes(router, authController);

  return router;
}
