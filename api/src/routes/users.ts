import { Router, type Request, type Response } from 'express';
import { withTransaction, type Database } from '../db/pool.js';
import { writeAudit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { hashPassword } from '../lib/password.js';
import { parse } from '../lib/validate.js';
import { requireRole } from '../middleware/auth.js';
import type { Role } from '../types.js';
import { createUserBody, idParam, updateUserBody, userListQuery } from './schemas.js';

type UserRow = {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  created_at: Date;
};

const USER_COLUMNS = 'id, email, full_name, role, is_active, created_at';

// password_hash is never selected, so it can never leak into a response.
const toUser = (r: UserRow) => ({
  id: r.id,
  email: r.email,
  fullName: r.full_name,
  role: r.role,
  isActive: r.is_active,
  createdAt: r.created_at,
});

export function usersRouter(db: Database): Router {
  const router = Router();

  // Staff members a ticket can be assigned to (used by the assign dropdown).
  router.get('/assignable', requireRole('technician', 'admin'), async (_req: Request, res: Response) => {
    const { rows } = await db.query<{ id: number; full_name: string }>(
      `SELECT id, full_name FROM users
        WHERE is_active = TRUE AND role IN ('technician', 'admin')
        ORDER BY full_name ASC`,
    );
    res.json({ data: rows.map((r) => ({ id: r.id, fullName: r.full_name })) });
  });

  // Everything below is admin-only.
  router.use(requireRole('admin'));

  router.get('/', async (req: Request, res: Response) => {
    const q = parse(userListQuery, req.query);
    const params: unknown[] = [];
    let whereSql = '';
    if (q.role) {
      params.push(q.role);
      whereSql = 'WHERE role = $1';
    }
    const count = await db.query<{ total: string | number }>(`SELECT COUNT(*) AS total FROM users ${whereSql}`, params);
    const { rows } = await db.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users ${whereSql}
        ORDER BY id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.pageSize, (q.page - 1) * q.pageSize],
    );
    res.json({ data: rows.map(toUser), page: q.page, pageSize: q.pageSize, total: Number(count.rows[0]?.total ?? 0) });
  });

  router.post('/', async (req: Request, res: Response) => {
    const admin = req.user!;
    const body = parse(createUserBody, req.body);

    const existing = await db.query('SELECT 1 FROM users WHERE email = $1', [body.email]);
    if (existing.rows.length > 0) throw conflict('A user with this email already exists');

    const passwordHash = await hashPassword(body.password);
    const user = await withTransaction(db, async (tx) => {
      const { rows } = await tx.query<UserRow>(
        `INSERT INTO users (email, full_name, password_hash, role)
         VALUES ($1, $2, $3, $4) RETURNING ${USER_COLUMNS}`,
        [body.email, body.fullName, passwordHash, body.role],
      );
      const created = rows[0]!;
      await writeAudit(tx, req, {
        actorId: admin.id,
        action: 'user.created',
        entityType: 'user',
        entityId: created.id,
        details: { email: created.email, role: created.role },
      });
      return created;
    });

    res.status(201).json({ user: toUser(user) });
  });

  router.patch('/:id', async (req: Request, res: Response) => {
    const admin = req.user!;
    const { id } = parse(idParam, req.params);
    const body = parse(updateUserBody, req.body);

    // Stop an admin from locking themselves out.
    if (id === admin.id && (body.role !== undefined || body.isActive !== undefined)) {
      throw badRequest('You cannot change your own role or active status');
    }

    const user = await withTransaction(db, async (tx) => {
      const { rows } = await tx.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
      const current = rows[0];
      if (!current) throw notFound('User not found');

      const changes: Record<string, { from: unknown; to: unknown }> = {};
      if (body.fullName !== undefined && body.fullName !== current.full_name) {
        changes.fullName = { from: current.full_name, to: body.fullName };
      }
      if (body.role !== undefined && body.role !== current.role) {
        changes.role = { from: current.role, to: body.role };
      }
      if (body.isActive !== undefined && body.isActive !== current.is_active) {
        changes.isActive = { from: current.is_active, to: body.isActive };
      }
      if (Object.keys(changes).length === 0) return current;

      const updated = await tx.query<UserRow>(
        `UPDATE users SET full_name = $1, role = $2, is_active = $3, updated_at = NOW()
          WHERE id = $4 RETURNING ${USER_COLUMNS}`,
        [body.fullName ?? current.full_name, body.role ?? current.role, body.isActive ?? current.is_active, id],
      );

      // A deactivated user loses all sessions right away.
      if (body.isActive === false) {
        await tx.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      }

      await writeAudit(tx, req, {
        actorId: admin.id,
        action: 'user.updated',
        entityType: 'user',
        entityId: id,
        details: changes,
      });
      return updated.rows[0]!;
    });

    res.json({ user: toUser(user) });
  });

  return router;
}
