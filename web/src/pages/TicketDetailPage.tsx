import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import type { Comment, Ticket, TimelineEvent } from '../api/types';
import { useAuth } from '../auth/useAuth';
import { PriorityBadge, StatusBadge } from '../components/Badges';
import { ErrorMessage } from '../components/ErrorMessage';
import { TechnicianActions } from '../components/TechnicianActions';
import { CATEGORY_LABELS, ROLE_LABELS, describeTimelineEvent, formatDate, isStaff } from '../lib/format';

type Detail = { ticket: Ticket; comments: Comment[]; timeline: TimelineEvent[] };

export function TicketDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState<unknown>(null);
  const [posting, setPosting] = useState(false);

  // Bumping `version` re-fetches the ticket (after a comment or an update).
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    api<Detail>(`/tickets/${id}`)
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [id, version]);

  const addComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    setPosting(true);
    setCommentError(null);
    try {
      await api(`/tickets/${id}/comments`, { method: 'POST', body: { body: comment } });
      setComment('');
      reload();
    } catch (err) {
      setCommentError(err);
    } finally {
      setPosting(false);
    }
  };

  if (error) return <ErrorMessage error={error} />;
  if (!detail || !user) return <p className="muted">Loading…</p>;
  const { ticket, comments, timeline } = detail;

  return (
    <article aria-labelledby="ticket-title">
      <p>
        <Link to="/tickets">← Back to tickets</Link>
      </p>
      <header className="ticket-header">
        <h1 id="ticket-title">
          <span className="muted">#{ticket.id}</span> {ticket.title}
        </h1>
        <div className="badge-row">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          <span className="badge">{CATEGORY_LABELS[ticket.category]}</span>
        </div>
        <p className="muted">
          Opened by {ticket.createdBy.fullName} on {formatDate(ticket.createdAt)} · Assignee:{' '}
          {ticket.assignee?.fullName ?? 'nobody yet'}
        </p>
      </header>

      <div className="detail-grid">
        <div>
          <section className="card" aria-labelledby="desc-title">
            <h2 id="desc-title">Description</h2>
            {/* Rendered as plain text: React escapes it, so user input cannot inject HTML. */}
            <p className="pre-wrap">{ticket.description}</p>
          </section>

          <section className="card" aria-labelledby="comments-title">
            <h2 id="comments-title">Comments ({comments.length})</h2>
            {comments.length === 0 && <p className="muted">No comments yet.</p>}
            <ol className="comment-list">
              {comments.map((c) => (
                <li key={c.id} className="comment">
                  <p className="comment-meta">
                    <strong>{c.author.fullName}</strong> <span className="role-tag">{ROLE_LABELS[c.author.role]}</span>{' '}
                    <time dateTime={c.createdAt}>{formatDate(c.createdAt)}</time>
                  </p>
                  <p className="pre-wrap">{c.body}</p>
                </li>
              ))}
            </ol>
            <form onSubmit={addComment}>
              <div className="field">
                <label htmlFor="new-comment">Add a comment</label>
                <textarea
                  id="new-comment"
                  rows={3}
                  maxLength={2000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </div>
              <ErrorMessage error={commentError} />
              <button type="submit" className="btn btn-primary" disabled={posting || !comment.trim()}>
                {posting ? 'Posting…' : 'Post comment'}
              </button>
            </form>
          </section>
        </div>

        <aside>
          {isStaff(user.role) && (
            <TechnicianActions
              key={ticket.updatedAt}
              ticket={ticket}
              currentUser={user}
              onUpdated={reload}
            />
          )}
          <section className="card" aria-labelledby="timeline-title">
            <h2 id="timeline-title">Timeline</h2>
            <ol className="timeline">
              {timeline.map((event) => (
                <li key={event.id}>
                  <time dateTime={event.createdAt}>{formatDate(event.createdAt)}</time>
                  {describeTimelineEvent(event).map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  {event.actor && <p className="muted">by {event.actor}</p>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </article>
  );
}
