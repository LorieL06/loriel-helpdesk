import type { Role, TicketCategory, TicketPriority, TicketStatus, TimelineEvent } from '../api/types';

export const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const CATEGORY_LABELS: Record<TicketCategory, string> = {
  hardware: 'Hardware',
  software: 'Software',
  network: 'Network',
  account: 'Account / access',
  other: 'Other',
};

export const ROLE_LABELS: Record<Role, string> = {
  user: 'User',
  technician: 'Technician',
  admin: 'Admin',
};

export const isStaff = (role: Role | undefined) => role === 'technician' || role === 'admin';

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

type Change = { from: unknown; to: unknown };
const isChange = (v: unknown): v is Change => typeof v === 'object' && v !== null && 'to' in v;

/** Turns an audit_log event into short human-readable lines for the timeline. */
export function describeTimelineEvent(event: TimelineEvent): string[] {
  if (event.action === 'ticket.created') return ['Ticket opened'];
  if (event.action !== 'ticket.updated') return [event.action];

  const lines: string[] = [];
  const { status, priority, assigneeId } = event.details;
  if (isChange(status)) {
    lines.push(
      `Status: ${STATUS_LABELS[status.from as TicketStatus] ?? String(status.from)} → ${
        STATUS_LABELS[status.to as TicketStatus] ?? String(status.to)
      }`,
    );
  }
  if (isChange(priority)) {
    lines.push(
      `Priority: ${PRIORITY_LABELS[priority.from as TicketPriority] ?? String(priority.from)} → ${
        PRIORITY_LABELS[priority.to as TicketPriority] ?? String(priority.to)
      }`,
    );
  }
  if (isChange(assigneeId)) lines.push(assigneeId.to === null ? 'Unassigned' : 'Assigned to a technician');
  return lines.length ? lines : ['Ticket updated'];
}
