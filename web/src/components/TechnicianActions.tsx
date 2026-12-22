import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { Ticket, TicketPriority, TicketStatus, User } from '../api/types';
import { PRIORITY_LABELS, STATUS_LABELS } from '../lib/format';
import { ErrorMessage } from './ErrorMessage';

type Props = { ticket: Ticket; currentUser: User; onUpdated: (ticket: Ticket) => void };

/** Status / priority / assignee controls shown to technicians and admins. */
export function TechnicianActions({ ticket, currentUser, onUpdated }: Props) {
  const [status, setStatus] = useState<TicketStatus>(ticket.status);
  const [priority, setPriority] = useState<TicketPriority>(ticket.priority);
  const [assigneeId, setAssigneeId] = useState<number | null>(ticket.assignee?.id ?? null);
  const [staff, setStaff] = useState<{ id: number; fullName: string }[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const isAdmin = currentUser.role === 'admin';

  useEffect(() => {
    if (!isAdmin) return;
    api<{ data: { id: number; fullName: string }[] }>('/users/assignable')
      .then((res) => setStaff(res.data))
      .catch(setError);
  }, [isAdmin]);

  const save = async (patch: { status?: TicketStatus; priority?: TicketPriority; assigneeId?: number | null }) => {
    setSaving(true);
    setError(null);
    try {
      const res = await api<{ ticket: Ticket }>(`/tickets/${ticket.id}`, { method: 'PATCH', body: patch });
      onUpdated(res.ticket);
      setAssigneeId(res.ticket.assignee?.id ?? null);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save({ status, priority, ...(isAdmin ? { assigneeId } : {}) });
  };

  const assignedToMe = ticket.assignee?.id === currentUser.id;

  return (
    <form className="card actions-card" onSubmit={onSubmit} aria-labelledby="actions-title">
      <h2 id="actions-title">Technician actions</h2>
      <div className="field">
        <label htmlFor="action-status">Status</label>
        <select id="action-status" value={status} onChange={(e) => setStatus(e.target.value as TicketStatus)}>
          {Object.entries(STATUS_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="action-priority">Priority</label>
        <select id="action-priority" value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
          {Object.entries(PRIORITY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {isAdmin && (
        <div className="field">
          <label htmlFor="action-assignee">Assignee</label>
          <select
            id="action-assignee"
            value={assigneeId ?? ''}
            onChange={(e) => setAssigneeId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </select>
        </div>
      )}
      <ErrorMessage error={error} />
      <div className="button-row">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          Save changes
        </button>
        {!isAdmin && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={saving}
            onClick={() => void save({ assigneeId: assignedToMe ? null : currentUser.id })}
          >
            {assignedToMe ? 'Unassign me' : 'Assign to me'}
          </button>
        )}
      </div>
    </form>
  );
}
