export interface PasswordResetEmail {
  to: string;
  resetUrl: string;
  expiresInMinutes: number;
}

export interface PasswordResetEmailProvider {
  sendPasswordResetEmail(message: PasswordResetEmail): Promise<void>;
}

export interface PasswordResetTokenRecord {
  uid: string;
  email: string;
  expiresAt: Date;
}

export interface PasswordResetOptions {
  frontendUrl: string;
  tokenTtlMinutes: number;
}

export interface PasswordResetEmailConfig {
  resendApiKey?: string;
  fromEmail?: string;
  frontendUrl?: string;
}
