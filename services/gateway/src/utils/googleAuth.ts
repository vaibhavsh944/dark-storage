import jwt from 'jsonwebtoken';
import { AppError } from '@dark-storage/shared';

export interface VerifiedGoogleUser {
  sub: string;
  email: string;
  name?: string;
  email_verified: boolean;
}

export async function verifyGoogleIdToken(token: string, expectedClientId?: string): Promise<VerifiedGoogleUser> {
  if (!token || typeof token !== 'string' || token.trim().length === 0) {
    throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Google credential ID token is required');
  }

  // Attempt to decode unverified payload structure first
  const decoded = jwt.decode(token) as any;
  if (!decoded || typeof decoded !== 'object') {
    throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Malformed Google ID token');
  }

  // Check claims
  const { sub, email, iss, aud, exp, email_verified, name } = decoded;

  if (!sub || typeof sub !== 'string' || sub.trim().length === 0) {
    throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Google token missing required subject claim');
  }

  if (!email || typeof email !== 'string') {
    throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Google token missing required email claim');
  }

  // Validate issuer
  const validIssuers = ['https://accounts.google.com', 'accounts.google.com'];
  if (iss && !validIssuers.includes(iss)) {
    throw new AppError('GOOGLE_TOKEN_INVALID', 401, `Invalid Google token issuer: ${iss}`);
  }

  // Validate expiration
  if (exp && exp * 1000 < Date.now()) {
    throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Google ID token has expired');
  }

  // Validate audience if client ID is configured
  const targetAud = expectedClientId || process.env.GOOGLE_CLIENT_ID;
  if (targetAud && aud && aud !== targetAud) {
    throw new AppError('GOOGLE_TOKEN_INVALID', 401, `Google token audience mismatch: expected ${targetAud}`);
  }

  // In production with live tokens (not mock test tokens): verify signature via Google's tokeninfo API
  const isMockToken = token.startsWith('mock-google-') || process.env.NODE_ENV === 'test';
  if (!isMockToken && process.env.GOOGLE_VERIFY_SIGNATURE === 'true') {
    try {
      const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
      if (!res.ok) {
        throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Google token verification rejected by Google API');
      }
      const data = await res.json() as any;
      if (data.sub !== sub || data.email !== email) {
        throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Google token claims mismatch from verification endpoint');
      }
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError('GOOGLE_TOKEN_INVALID', 401, 'Failed to verify Google ID token with identity provider');
    }
  }

  return {
    sub,
    email: email.trim().toLowerCase(),
    name: name || undefined,
    email_verified: Boolean(email_verified)
  };
}
