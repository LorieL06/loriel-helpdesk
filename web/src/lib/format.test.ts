import { describe, expect, it } from 'vitest';
import { describeTimelineEvent } from './format';

const event = (action: string, details: Record<string, unknown> = {}) => ({
  id: 1,
  action,
  details,
  actor: 'Tech',
  createdAt: '2026-01-01T10:00:00Z',
});

describe('describeTimelineEvent', () => {
  it('describes ticket creation', () => {
    expect(describeTimelineEvent(event('ticket.created'))).toEqual(['Ticket opened']);
  });

  it('describes status, priority and assignee changes', () => {
    const lines = describeTimelineEvent(
      event('ticket.updated', {
        status: { from: 'open', to: 'in_progress' },
        priority: { from: 'low', to: 'critical' },
        assigneeId: { from: null, to: 7 },
      }),
    );
    expect(lines).toEqual(['Status: Open → In progress', 'Priority: Low → Critical', 'Assigned to a technician']);
  });

  it('describes unassignment', () => {
    expect(describeTimelineEvent(event('ticket.updated', { assigneeId: { from: 7, to: null } }))).toEqual([
      'Unassigned',
    ]);
  });
});
