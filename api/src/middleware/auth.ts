import type { NextFunction, Request, Response } from 'express';
import type { Database } from '../db/pool.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/tokens.js';
import type { Role } from '../types.js';

type UserRow = { id: number; email: string; full_name: string; role: Role; is_active: boolean };

/**
 * Checks the `Authorization: Bearer <jwt>` header. The user is re-loaded from
 * the database on every request, so a deactivated user or a changed role takes
 * effect immediately instead of waiting for the token to expire.
 */
export function authenticate(db: Database, secret: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.get('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized();

    let userId: number;
    try {
      const claims = await verifyAccessToken(token, secret);
      userId = Number(claims.sub);
    } catch {
      throw unauthorized('Invalid or expired token');
    }

    const { rows } = await db.query<UserRow>(
      'SELECT id, email, full_name, role, is_active FROM users WHERE id = $1',
      [userId],
    );
    const row = rows[0];
    if (!row || !row.is_active) throw unauthorized('Account is not active');

    req.user = { id: row.id, email: row.email, fullName: row.full_name, role: row.role };
    next();
  };
}

/** Role-based access control: allow the request only for the listed roles. */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };
}
