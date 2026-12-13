import { Resend } from 'resend';
import type { PasswordResetEmail, PasswordResetEmailProvider } from './password-reset.types.js';

export class ResendPasswordResetAdapter implements PasswordResetEmailProvider {
  constructor(
    private readonly apiKey: string | undefined,
    private readonly fromEmail: string | undefined
  ) {}

  async sendPasswordResetEmail(message: PasswordResetEmail): Promise<void> {
    if (!this.apiKey || !this.fromEmail) {
      throw new Error('Password reset email is not configured.');
    }

    const resend = new Resend(this.apiKey);
    const { error } = await resend.emails.send({
      from: this.fromEmail,
      to: message.to,
      subject: 'Reset your SynCorrazon password',
      text: [
        'We received a request to reset your SynCorrazon password.',
        `Use this secure link to choose a new password: ${message.resetUrl}`,
        `This link expires in ${message.expiresInMinutes} minutes.`,
        'If you did not request this, you can safely ignore this email.',
      ].join('\n\n'),
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1a1a2e;max-width:560px;margin:0 auto;padding:24px">
          <h1 style="font-size:24px">Reset your password</h1>
          <p>We received a request to reset your SynCorrazon password.</p>
          <p><a href="${message.resetUrl}" style="display:inline-block;padding:12px 20px;background:#00d2ff;color:#1a1a2e;text-decoration:none;border-radius:8px;font-weight:600">Reset password</a></p>
          <p>This link expires in ${message.expiresInMinutes} minutes.</p>
          <p>If you did not request this, you can safely ignore this email.</p>
        </div>
      `,
    });

    if (error) throw new Error(`Unable to send password reset email: ${error.message}`);
  }
}
