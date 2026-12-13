import { auth } from '../../config/firebase.js';
import type { PasswordResetEmailProvider } from './password-reset.types.js';

const RESET_LINK_EXPIRY_MINUTES = 60;

export class PasswordResetService {
  constructor(
    private readonly emailProvider: PasswordResetEmailProvider,
    private readonly frontendUrl: string | undefined
  ) {}

  async requestPasswordReset(email: string): Promise<void> {
    if (!this.frontendUrl) {
      throw new Error('Password reset frontend URL is not configured.');
    }

    let user;
    try {
      user = await auth.getUserByEmail(email);
    } catch (error) {
      if ((error as { code?: string }).code === 'auth/user-not-found') return;
      throw error;
    }

    const resetUrl = await auth.generatePasswordResetLink(user.email || email, {
      url: `${this.frontendUrl.replace(/\/$/, '')}/login`,
      handleCodeInApp: false,
    });

    await this.emailProvider.sendPasswordResetEmail({
      to: user.email || email,
      resetUrl,
      expiresInMinutes: RESET_LINK_EXPIRY_MINUTES,
    });
  }
}
