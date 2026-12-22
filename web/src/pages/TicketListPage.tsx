import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api/client';
import type { Paginated, Ticket, TicketPriority, TicketStatus } from '../api/types';
import { useAuth } from '../auth/useAuth';
import { PriorityBadge, StatusBadge } from '../components/Badges';
import { ErrorMessage } from '../components/ErrorMessage';
import { Pagination } from '../components/Pagination';
import { TicketFilters, type Filters } from '../components/TicketFilters';
import { CATEGORY_LABELS, formatDate, isStaff } from '../lib/format';

const PAGE_SIZE = 10;

export function TicketListPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [result, setResult] = useState<Paginated<Ticket> | null>(null);
  const [error, setError] = useState<unknown>(null);

  // Filters live in the URL so a filtered view can be bookmarked or shared.
  const filters: Filters = {
    status: (params.get('status') as TicketStatus | null) ?? undefined,
    priority: (params.get('priority') as TicketPriority | null) ?? undefined,
    assignee: params.get('assignee') ?? undefined,
    search: params.get('search') ?? undefined,
  };
  const page = Number(params.get('page') ?? '1') || 1;
  const queryKey = params.toString();

  useEffect(() => {
    let cancelled = false;
    const query = Object.fromEntries(new URLSearchParams(queryKey));
    api<Paginated<Ticket>>('/tickets', { query: { ...query, pageSize: PAGE_SIZE } })
      .then((data) => {
        if (cancelled) return;
        setResult(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey]);

  const updateParams = (next: Filters, nextPage = 1) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, String(v));
    if (nextPage > 1) p.set('page', String(nextPage));
    setParams(p);
  };

  return (
    <section aria-labelledby="tickets-title">
      <div className="page-header">
        <h1 id="tickets-title">{isStaff(user?.role) ? 'All tickets' : 'My tickets'}</h1>
        <Link to="/tickets/new" className="btn btn-primary">
          New ticket
        </Link>
      </div>

      <TicketFilters value={filters} showAssignee={isStaff(user?.role)} onChange={(f) => updateParams(f)} />
      <ErrorMessage error={error} />

      {result && result.data.length === 0 && <p className="empty">No tickets match these filters.</p>}
      {result && result.data.length > 0 && (
        <>
          <div className="table-wrap">
            <table className="ticket-table">
              <caption className="visually-hidden">Tickets</caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Title</th>
                  <th scope="col">Status</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Category</th>
                  <th scope="col">Assignee</th>
                  <th scope="col">Opened</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((t) => (
                  <tr key={t.id}>
                    <td data-label="#">{t.id}</td>
                    <td data-label="Title">
                      <Link to={`/tickets/${t.id}`}>{t.title}</Link>
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={t.status} />
                    </td>
                    <td data-label="Priority">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td data-label="Category">{CATEGORY_LABELS[t.category]}</td>
                    <td data-label="Assignee">{t.assignee?.fullName ?? <span className="muted">Unassigned</span>}</td>
                    <td data-label="Opened">{formatDate(t.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={result.page}
            pageSize={result.pageSize}
            total={result.total}
            onPage={(p) => updateParams(filters, p)}
          />
        </>
      )}
      {!result && !error && <p className="muted">Loading…</p>}
      {page > 1 && result?.data.length === 0 && (
        <button type="button" className="btn btn-secondary" onClick={() => updateParams(filters, 1)}>
          Back to first page
        </button>
      )}
    </section>
  );
}
