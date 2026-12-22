import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { AdminUser, Paginated, Role } from '../api/types';
import { useAuth } from '../auth/useAuth';
import { ErrorMessage } from '../components/ErrorMessage';
import { ROLE_LABELS, formatDate } from '../lib/format';

const emptyForm = { email: '', fullName: '', password: '', role: 'user' as Role };

export function AdminUsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<unknown>(null);

  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    api<Paginated<AdminUser>>('/users', { query: { pageSize: 100 } })
      .then((res) => {
        if (!cancelled) setUsers(res.data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const update = async (id: number, patch: { role?: Role; isActive?: boolean }) => {
    setError(null);
    try {
      await api(`/users/${id}`, { method: 'PATCH', body: patch });
      reload();
    } catch (err) {
      setError(err);
    }
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    try {
      await api('/users', { method: 'POST', body: form });
      setForm(emptyForm);
      reload();
    } catch (err) {
      setFormError(err);
    }
  };

  return (
    <section aria-labelledby="users-title">
      <h1 id="users-title">Users</h1>
      <ErrorMessage error={error} />
      <div className="table-wrap">
        <table>
          <caption className="visually-hidden">Helpdesk users</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">Created</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isMe = u.id === me?.id;
              return (
                <tr key={u.id}>
                  <td data-label="Name">{u.fullName}</td>
                  <td data-label="Email">{u.email}</td>
                  <td data-label="Role">
                    <label className="visually-hidden" htmlFor={`role-${u.id}`}>
                      Role for {u.fullName}
                    </label>
                    <select
                      id={`role-${u.id}`}
                      value={u.role}
                      disabled={isMe}
                      onChange={(e) => void update(u.id, { role: e.target.value as Role })}
                    >
                      {Object.entries(ROLE_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-label="Status">
                    <button
                      type="button"
                      className={`btn ${u.isActive ? 'btn-secondary' : 'btn-danger'}`}
                      disabled={isMe}
                      aria-pressed={u.isActive}
                      onClick={() => void update(u.id, { isActive: !u.isActive })}
                    >
                      {u.isActive ? 'Active' : 'Disabled'}
                    </button>
                  </td>
                  <td data-label="Created">{formatDate(u.createdAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <form className="card narrow" onSubmit={create} aria-labelledby="create-user-title">
        <h2 id="create-user-title">Add user</h2>
        <div className="field">
          <label htmlFor="new-name">Full name</label>
          <input
            id="new-name"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="new-email">Email</label>
          <input
            id="new-email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            required
          />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="new-password">Initial password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="new-role">Role</label>
            <select id="new-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {Object.entries(ROLE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <ErrorMessage error={formError} />
        <button type="submit" className="btn btn-primary">
          Create user
        </button>
      </form>
    </section>
  );
}
