import { randomUUID } from 'node:crypto';
import { Router, type CookieOptions, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Database } from '../db/pool.js';
import { writeAudit } from '../lib/audit.js';
import { unauthorized } from '../lib/errors.js';
import { getDummyHash, verifyPassword } from '../lib/password.js';
import { generateRefreshToken, hashToken, signAccessToken } from '../lib/tokens.js';
import { parse } from '../lib/validate.js';
import { authenticate } from '../middleware/auth.js';
import type { Role } from '../types.js';

export const REFRESH_COOKIE = 'refresh_token';
const REFRESH_COOKIE_PATH = '/api/auth';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(128),
});

type DbUser = { id: number; email: string; full_name: string; role: Role; is_active: boolean };

const publicUser = (u: DbUser) => ({ id: u.id, email: u.email, fullName: u.full_name, role: u.role });

export function authRouter(db: Database, config: Config): Router {
  const router = Router();

  // Brute-force protection for credential endpoints (per client IP).
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.authRateLimitMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts, try again later' } },
  });

  const cookieOptions = (): CookieOptions => ({
    httpOnly: true, // not readable from JavaScript (XSS cannot steal it)
    secure: config.cookieSecure, // HTTPS only
    sameSite: 'strict', // never sent on cross-site requests (CSRF protection)
    path: REFRESH_COOKIE_PATH, // only sent to /api/auth/*
    maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });

  const clearCookie = (res: Response) => {
    const { maxAge: _maxAge, ...opts } = cookieOptions();
    res.clearCookie(REFRESH_COOKIE, opts);
  };

  /** Creates a refresh token row (hash only) and sets the cookie. */
  async function issueRefreshToken(res: Response, userId: number, familyId: string) {
    const token = generateRefreshToken();
    const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
    await db.query(
      'INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at) VALUES ($1, $2, $3, $4)',
      [userId, hashToken(token), familyId, expiresAt],
    );
    res.cookie(REFRESH_COOKIE, token, cookieOptions());
  }

  const accessTokenFor = (u: DbUser) =>
    signAccessToken({ id: u.id, role: u.role }, config.jwtAccessSecret, config.accessTokenTtlSeconds);

  router.post('/login', authLimiter, async (req: Request, res: Response) => {
    const { email, password } = parse(loginSchema, req.body);
    const { rows } = await db.query<DbUser & { password_hash: string }>(
      'SELECT id, email, full_name, role, is_active, password_hash FROM users WHERE email = $1',
      [email],
    );
    const user = rows[0];

    // Always run one hash verification so response time does not reveal
    // whether the email exists.
    const ok = user
      ? await verifyPassword(user.password_hash, password)
      : (await verifyPassword(await getDummyHash(), password), false);

    if (!user || !ok || !user.is_active) {
      await writeAudit(db, req, {
        actorId: user?.id ?? null,
        action: 'auth.login_failed',
        entityType: 'session',
        details: { email, reason: !user ? 'unknown_email' : !ok ? 'bad_password' : 'inactive' },
      });
      throw unauthorized('Invalid email or password');
    }

    await issueRefreshToken(res, user.id, randomUUID());
    await writeAudit(db, req, { actorId: user.id, action: 'auth.login', entityType: 'session', entityId: user.id });
    res.json({ accessToken: await accessTokenFor(user), user: publicUser(user) });
  });

  router.post('/refresh', authLimiter, async (req: Request, res: Response) => {
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    if (typeof token !== 'string' || token.length === 0 || token.length > 200) {
      throw unauthorized('No refresh token');
    }

    const { rows } = await db.query<
      DbUser & { token_id: number; family_id: string; expires_at: Date; revoked_at: Date | null }
    >(
      `SELECT rt.id AS token_id, rt.family_id, rt.expires_at, rt.revoked_at,
              u.id, u.email, u.full_name, u.role, u.is_active
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
        WHERE rt.token_hash = $1`,
      [hashToken(token)],
    );
    const row = rows[0];
    if (!row) {
      clearCookie(res);
      throw unauthorized('Invalid refresh token');
    }

    const revokeFamily = () =>
      db.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL', [
        row.family_id,
      ]);

    // A token that was already rotated is being used again: it was probably
    // stolen. Revoke the whole family so both the attacker and the victim
    // have to log in again.
    if (row.revoked_at) {
      await revokeFamily();
      await writeAudit(db, req, {
        actorId: row.id,
        action: 'auth.refresh_reuse_detected',
        entityType: 'session',
        entityId: row.id,
        details: { familyId: row.family_id },
      });
      clearCookie(res);
      throw unauthorized('Refresh token reuse detected; please log in again');
    }

    if (new Date(row.expires_at).getTime() <= Date.now() || !row.is_active) {
      await revokeFamily();
      clearCookie(res);
      throw unauthorized('Session expired');
    }

    // Rotate: the old token becomes invalid, a new one is issued in the same family.
    const rotated = await db.query(
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL RETURNING id',
      [row.token_id],
    );
    if (rotated.rowCount !== 1) {
      // Lost a race with a parallel refresh using the same token.
      await revokeFamily();
      clearCookie(res);
      throw unauthorized('Refresh token reuse detected; please log in again');
    }

    await issueRefreshToken(res, row.id, row.family_id);
    await writeAudit(db, req, { actorId: row.id, action: 'auth.refresh', entityType: 'session', entityId: row.id });
    res.json({ accessToken: await accessTokenFor(row), user: publicUser(row) });
  });

  router.post('/logout', async (req: Request, res: Response) => {
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    if (typeof token === 'string' && token.length > 0 && token.length <= 200) {
      const { rows } = await db.query<{ user_id: number; family_id: string }>(
        'SELECT user_id, family_id FROM refresh_tokens WHERE token_hash = $1',
        [hashToken(token)],
      );
      const row = rows[0];
      if (row) {
        await db.query(
          'UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL',
          [row.family_id],
        );
        await writeAudit(db, req, {
          actorId: row.user_id,
          action: 'auth.logout',
          entityType: 'session',
          entityId: row.user_id,
        });
      }
    }
    clearCookie(res);
    res.status(204).end();
  });

  router.get('/me', authenticate(db, config.jwtAccessSecret), (req: Request, res: Response) => {
    res.json({ user: req.user });
  });

  return router;
}
