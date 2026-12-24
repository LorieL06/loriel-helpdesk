import type { Request } from 'express';
import type { Queryable } from '../db/pool.js';

export type AuditEntry = {
  actorId: number | null;
  action: string;
  entityType: 'user' | 'ticket' | 'comment' | 'session';
  entityId?: number | null;
  details?: Record<string, unknown>;
};

export async function writeAudit(db: Queryable, req: Request, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details, ip_address, request_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.actorId,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      JSON.stringify(entry.details ?? {}),
      req.ip ?? null,
      String(req.id ?? ''),
    ],
  );
}
