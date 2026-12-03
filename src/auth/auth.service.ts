import { createHash } from 'node:crypto';
import { auth } from '../config/firebase.js';
import { logger } from '../utils/logger.js';

const decodeJwtSegment = (segment: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Record<string, unknown>;

const getTokenMetadata = (token: string) => {
  const parts = token.split('.');
  const metadata: Record<string, unknown> = {
    segmentCount: parts.length,
    tokenLength: token.length,
    signatureSegmentLength: parts[2]?.length ?? 0,
  };

  if (parts.length !== 3) return metadata;

  try {
    const header = decodeJwtSegment(parts[0]);
    const payload = decodeJwtSegment(parts[1]);
    return {
      ...metadata,
      algorithm: typeof header.alg === 'string' ? header.alg : null,
      keyId: typeof header.kid === 'string' ? header.kid : null,
      audience: typeof payload.aud === 'string' ? payload.aud : null,
      issuer: typeof payload.iss === 'string' ? payload.iss : null,
    };
  } catch {
    return { ...metadata, metadataDecodeFailed: true };
  }
};

const getFingerprintMatch = (token: string, clientFingerprint: string | null) => {
  if (!/^[a-f0-9]{64}$/i.test(clientFingerprint ?? '')) return null;

  const serverFingerprint = createHash('sha256').update(token, 'utf8').digest('hex');
  return serverFingerprint === clientFingerprint?.toLowerCase();
};
import type { AuthRepository } from './auth.repo.js';
import type { User } from './auth.types.js';

export class AuthService {
  constructor(private authRepository: AuthRepository) {}

  async authenticate(
    idToken: string,
    clientFingerprint: string | null = null
  ): Promise<User> {
    let decoded;
    try {
      decoded = await auth.verifyIdToken(idToken);
    } catch (error) {
      // Temporary diagnostics: never log the token or either fingerprint.
      logger.warn('Firebase ID token verification failed', {
        ...getTokenMetadata(idToken),
        fingerprintMatches: getFingerprintMatch(idToken, clientFingerprint),
        firebaseErrorCode:
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code: unknown }).code)
            : null,
      });
      throw error;
    }

    // Check if user exists
    let user = await this.authRepository.findByUid(decoded.uid);

    if (!user) {
      // Create new user
      user = await this.authRepository.create({
        uid: decoded.uid,
        email: decoded.email,
        displayName: decoded.name,
        photoURL: decoded.picture,
      });
    }

    return user;
  }

  async getProfile(uid: string): Promise<User | null> {
    return this.authRepository.findByUid(uid);
  }
}
