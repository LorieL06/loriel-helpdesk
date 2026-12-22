import { useState, type FormEvent } from 'react';
import type { TicketPriority, TicketStatus } from '../api/types';
import { PRIORITY_LABELS, STATUS_LABELS } from '../lib/format';

export type Filters = {
  status?: TicketStatus;
  priority?: TicketPriority;
  assignee?: string; // "me" | "unassigned"
  search?: string;
};

type Props = {
  value: Filters;
  showAssignee: boolean;
  onChange: (next: Filters) => void;
};

export function TicketFilters({ value, showAssignee, onChange }: Props) {
  const [search, setSearch] = useState(value.search ?? '');

  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch });
  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    set({ search: search.trim() || undefined });
  };

  return (
    <form className="filters" role="search" aria-label="Filter tickets" onSubmit={submitSearch}>
      <div className="field">
        <label htmlFor="filter-search">Search title</label>
        <input
          id="filter-search"
          type="search"
          value={search}
          maxLength={100}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="e.g. VPN"
        />
      </div>
      <div className="field">
        <label htmlFor="filter-status">Status</label>
        <select
          id="filter-status"
          value={value.status ?? ''}
          onChange={(e) => set({ status: (e.target.value || undefined) as TicketStatus | undefined })}
        >
          <option value="">All</option>
          {Object.entries(STATUS_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="filter-priority">Priority</label>
        <select
          id="filter-priority"
          value={value.priority ?? ''}
          onChange={(e) => set({ priority: (e.target.value || undefined) as TicketPriority | undefined })}
        >
          <option value="">All</option>
          {Object.entries(PRIORITY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {showAssignee && (
        <div className="field">
          <label htmlFor="filter-assignee">Assignee</label>
          <select
            id="filter-assignee"
            value={value.assignee ?? ''}
            onChange={(e) => set({ assignee: e.target.value || undefined })}
          >
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
          </select>
        </div>
      )}
      <button type="submit" className="btn btn-secondary">
        Search
      </button>
    </form>
  );
}
