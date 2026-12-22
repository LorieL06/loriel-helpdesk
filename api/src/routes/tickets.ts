import { Router, type Request, type Response } from 'express';
import { withTransaction, type Database, type Queryable } from '../db/pool.js';
import { writeAudit } from '../lib/audit.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { requireRole } from '../middleware/auth.js';
import type { AuthUser, TicketCategory, TicketPriority, TicketStatus } from '../types.js';
import { createCommentBody, createTicketBody, idParam, ticketListQuery, updateTicketBody } from './schemas.js';

type TicketRow = {
  id: number;
  title: string;
  description: string;
  category: TicketCategory;
  status: TicketStatus;
  priority: TicketPriority;
  created_by: number;
  creator_name: string;
  assignee_id: number | null;
  assignee_name: string | null;
  created_at: Date;
  updated_at: Date;
};

const TICKET_SELECT = `
  SELECT t.id, t.title, t.description, t.category, t.status, t.priority,
         t.created_by, c.full_name AS creator_name,
         t.assignee_id, a.full_name AS assignee_name,
         t.created_at, t.updated_at
    FROM tickets t
    JOIN users c ON c.id = t.created_by
    LEFT JOIN users a ON a.id = t.assignee_id`;

const toTicket = (r: TicketRow) => ({
  id: r.id,
  title: r.title,
  description: r.description,
  category: r.category,
  status: r.status,
  priority: r.priority,
  createdBy: { id: r.created_by, fullName: r.creator_name },
  assignee: r.assignee_id === null ? null : { id: r.assignee_id, fullName: r.assignee_name ?? '' },
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const isStaff = (u: AuthUser) => u.role === 'technician' || u.role === 'admin';

/**
 * Loads a ticket the current user is allowed to see. Regular users get a
 * 404 (not 403) for other people's tickets so IDs cannot be probed (IDOR).
 */
async function loadVisibleTicket(db: Queryable, user: AuthUser, id: number): Promise<TicketRow> {
  const { rows } = await db.query<TicketRow>(`${TICKET_SELECT} WHERE t.id = $1`, [id]);
  const ticket = rows[0];
  if (!ticket || (!isStaff(user) && ticket.created_by !== user.id)) throw notFound('Ticket not found');
  return ticket;
}

export function ticketsRouter(db: Database): Router {
  const router = Router();

  // GET /api/tickets?status=&priority=&assignee=&search=&page=&pageSize=
  router.get('/', async (req: Request, res: Response) => {
    const user = req.user!;
    const q = parse(ticketListQuery, req.query);

    // Build the WHERE clause from fixed fragments; values always go through
    // numbered parameters, never string concatenation.
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (fragment: string, value: unknown) => {
      params.push(value);
      where.push(fragment.replace('?', `$${params.length}`));
    };

    if (!isStaff(user)) add('t.created_by = ?', user.id);
    if (q.status) add('t.status = ?', q.status);
    if (q.priority) add('t.priority = ?', q.priority);
    if (q.assignee === 'me') add('t.assignee_id = ?', user.id);
    else if (q.assignee === 'unassigned') where.push('t.assignee_id IS NULL');
    else if (typeof q.assignee === 'number') add('t.assignee_id = ?', q.assignee);
    if (q.search) add('t.title ILIKE ?', `%${q.search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countResult = await db.query<{ total: string | number }>(
      `SELECT COUNT(*) AS total FROM tickets t ${whereSql}`,
      params,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);

    const offset = (q.page - 1) * q.pageSize;
    const { rows } = await db.query<TicketRow>(
      `${TICKET_SELECT} ${whereSql} ORDER BY t.created_at DESC, t.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.pageSize, offset],
    );

    res.json({ data: rows.map(toTicket), page: q.page, pageSize: q.pageSize, total });
  });

  router.post('/', async (req: Request, res: Response) => {
    const user = req.user!;
    const body = parse(createTicketBody, req.body);

    const id = await withTransaction(db, async (tx) => {
      const { rows } = await tx.query<{ id: number }>(
        `INSERT INTO tickets (title, description, category, priority, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [body.title, body.description, body.category, body.priority, user.id],
      );
      const ticketId = rows[0]!.id;
      await writeAudit(tx, req, {
        actorId: user.id,
        action: 'ticket.created',
        entityType: 'ticket',
        entityId: ticketId,
        details: { status: 'open', priority: body.priority },
      });
      return ticketId;
    });

    res.status(201).json({ ticket: toTicket(await loadVisibleTicket(db, user, id)) });
  });

  // Ticket detail with comments and a status timeline built from audit_log.
  router.get('/:id', async (req: Request, res: Response) => {
    const user = req.user!;
    const { id } = parse(idParam, req.params);
    const ticket = await loadVisibleTicket(db, user, id);

    const comments = await db.query<{
      id: number;
      body: string;
      created_at: Date;
      author_id: number;
      author_name: string;
      author_role: string;
    }>(
      `SELECT c.id, c.body, c.created_at, u.id AS author_id, u.full_name AS author_name, u.role AS author_role
         FROM ticket_comments c JOIN users u ON u.id = c.author_id
        WHERE c.ticket_id = $1 ORDER BY c.created_at ASC, c.id ASC`,
      [id],
    );

    const timeline = await db.query<{
      id: number;
      action: string;
      details: Record<string, unknown>;
      created_at: Date;
      actor_name: string | null;
    }>(
      `SELECT l.id, l.action, l.details, l.created_at, u.full_name AS actor_name
         FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id
        WHERE l.entity_type = 'ticket' AND l.entity_id = $1
        ORDER BY l.created_at ASC, l.id ASC`,
      [id],
    );

    res.json({
      ticket: toTicket(ticket),
      comments: comments.rows.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.created_at,
        author: { id: c.author_id, fullName: c.author_name, role: c.author_role },
      })),
      timeline: timeline.rows.map((e) => ({
        id: e.id,
        action: e.action,
        details: typeof e.details === 'string' ? (JSON.parse(e.details) as Record<string, unknown>) : e.details,
        actor: e.actor_name,
        createdAt: e.created_at,
      })),
    });
  });

  // Technician/admin actions: change status, priority, assignee.
  router.patch('/:id', requireRole('technician', 'admin'), async (req: Request, res: Response) => {
    const user = req.user!;
    const { id } = parse(idParam, req.params);
    const body = parse(updateTicketBody, req.body);

    if (body.assigneeId !== undefined && body.assigneeId !== null) {
      // Technicians may only take a ticket themselves; admins may assign any staff member.
      if (user.role === 'technician' && body.assigneeId !== user.id) {
        throw forbidden('Technicians can only assign tickets to themselves');
      }
      const { rows } = await db.query<{ id: number }>(
        `SELECT id FROM users WHERE id = $1 AND is_active = TRUE AND role IN ('technician', 'admin')`,
        [body.assigneeId],
      );
      if (!rows[0]) throw badRequest('Assignee must be an active technician or admin');
    }

    await withTransaction(db, async (tx) => {
      const current = await loadVisibleTicket(tx, user, id);
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      if (body.status !== undefined && body.status !== current.status) {
        changes.status = { from: current.status, to: body.status };
      }
      if (body.priority !== undefined && body.priority !== current.priority) {
        changes.priority = { from: current.priority, to: body.priority };
      }
      if (body.assigneeId !== undefined && body.assigneeId !== current.assignee_id) {
        changes.assigneeId = { from: current.assignee_id, to: body.assigneeId };
      }
      if (Object.keys(changes).length === 0) return;

      await tx.query(
        `UPDATE tickets
            SET status = $1, priority = $2, assignee_id = $3, updated_at = NOW()
          WHERE id = $4`,
        [
          body.status ?? current.status,
          body.priority ?? current.priority,
          body.assigneeId !== undefined ? body.assigneeId : current.assignee_id,
          id,
        ],
      );
      await writeAudit(tx, req, {
        actorId: user.id,
        action: 'ticket.updated',
        entityType: 'ticket',
        entityId: id,
        details: changes,
      });
    });

    res.json({ ticket: toTicket(await loadVisibleTicket(db, user, id)) });
  });

  router.post('/:id/comments', async (req: Request, res: Response) => {
    const user = req.user!;
    const { id } = parse(idParam, req.params);
    const { body } = parse(createCommentBody, req.body);
    await loadVisibleTicket(db, user, id);

    const comment = await withTransaction(db, async (tx) => {
      const { rows } = await tx.query<{ id: number; created_at: Date }>(
        'INSERT INTO ticket_comments (ticket_id, author_id, body) VALUES ($1, $2, $3) RETURNING id, created_at',
        [id, user.id, body],
      );
      const row = rows[0]!;
      await writeAudit(tx, req, {
        actorId: user.id,
        action: 'comment.created',
        entityType: 'comment',
        entityId: row.id,
        details: { ticketId: id },
      });
      return row;
    });

    res.status(201).json({
      comment: {
        id: comment.id,
        body,
        createdAt: comment.created_at,
        author: { id: user.id, fullName: user.fullName, role: user.role },
      },
    });
  });

  return router;
}
