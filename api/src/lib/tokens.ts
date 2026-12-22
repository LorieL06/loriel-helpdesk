import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { Role } from '../types.js';

const ISSUER = 'loriel-helpdesk';
const AUDIENCE = 'loriel-helpdesk-web';

export type AccessTokenClaims = { sub: string; role: Role };

/** Short-lived JWT (HS256) sent by the browser in the Authorization header. */
export async function signAccessToken(
  user: { id: number; role: Role },
  secret: string,
  ttlSeconds: number,
): Promise<string> {
  return new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(user.id))
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(new TextEncoder().encode(secret));
}

export async function verifyAccessToken(token: string, secret: string): Promise<AccessTokenClaims> {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithms: ['HS256'],
  });
  if (typeof payload.sub !== 'string' || typeof payload.role !== 'string') {
    throw new Error('Malformed token');
  }
  return { sub: payload.sub, role: payload.role as Role };
}

/** Opaque random refresh token. Only its hash is stored in the database. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
