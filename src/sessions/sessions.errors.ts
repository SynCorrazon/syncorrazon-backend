import { AppError } from '../core/errors/custom-errors.js';

/** The account is at its device limit; the caller may ask the current device to hand over. */
export class SessionLimitError extends AppError {
  constructor(activeDevice: { deviceLabel: string; lastSeenAt: Date }) {
    super(
      'This account is already signed in on another device.',
      409,
      'SESSION_LIMIT_REACHED',
      {
        activeDevice: {
          deviceLabel: activeDevice.deviceLabel,
          lastSeenAt: activeDevice.lastSeenAt.toISOString(),
        },
      }
    );
  }
}

export class SessionRequiredError extends AppError {
  constructor() {
    super('A device session is required.', 401, 'SESSION_REQUIRED');
  }
}

export class SessionRevokedError extends AppError {
  constructor() {
    super('You were signed out because this account was used on another device.', 401, 'SESSION_REVOKED');
  }
}

export class TakeoverCooldownError extends AppError {
  constructor(retryAfterSeconds: number) {
    super(
      'You switched devices very recently. Please wait a moment before switching again.',
      429,
      'TAKEOVER_COOLDOWN',
      { retryAfterSeconds }
    );
  }
}
