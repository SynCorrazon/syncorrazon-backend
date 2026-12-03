import { createHash, verify as verifySignature } from 'node:crypto';
import { auth } from '../config/firebase.js';
import { logger } from '../utils/logger.js';
import type { AuthRepository } from './auth.repo.js';
import type { User } from './auth.types.js';

const FIREBASE_SIGNING_CERTIFICATES_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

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

const inspectGoogleSignature = async (token: string): Promise<Record<string, unknown>> => {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { independentSignatureCheck: 'skipped_invalid_jwt_shape' };
  }

  try {
    const header = decodeJwtSegment(parts[0]);
    const keyId = header.kid;
    if (header.alg !== 'RS256' || typeof keyId !== 'string' || keyId.length === 0) {
      return { independentSignatureCheck: 'skipped_invalid_jwt_header' };
    }

    const response = await fetch(FIREBASE_SIGNING_CERTIFICATES_URL, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return {
        independentSignatureCheck: 'certificate_fetch_failed',
        certificateHttpStatus: response.status,
      };
    }

    const certificates = (await response.json()) as Record<string, unknown>;
    const certificate = Object.hasOwn(certificates, keyId) ? certificates[keyId] : undefined;
    if (typeof certificate !== 'string') {
      return {
        independentSignatureCheck: 'key_id_not_found',
        certificateHttpStatus: response.status,
      };
    }

    const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = Buffer.from(parts[2], 'base64url');
    const signatureValid = verifySignature('RSA-SHA256', signedContent, certificate, signature);
    const cacheControl = response.headers.get('cache-control') ?? '';
    const maxAge = cacheControl.match(/(?:^|,)\s*max-age=(\d+)/i)?.[1];

    return {
      independentSignatureCheck: 'completed',
      certificateHttpStatus: response.status,
      keyIdFound: true,
      signatureValid,
      certificateCacheMaxAgeSeconds: maxAge ? Number(maxAge) : null,
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : null;
    const name = error instanceof Error ? error.name : null;
    return {
      independentSignatureCheck: 'failed',
      independentSignatureErrorCode: code,
      independentSignatureErrorName: name,
    };
  }
};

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
      const signatureDiagnostics = await inspectGoogleSignature(idToken);
      logger.warn('Firebase ID token verification failed', {
        ...getTokenMetadata(idToken),
        ...signatureDiagnostics,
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
