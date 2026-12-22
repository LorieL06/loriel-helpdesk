import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../auth/useAuth';
import { ROLE_LABELS } from '../lib/format';

export function Layout() {
  const { user, logout } = useAuth();
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="container topbar-inner">
          <NavLink to="/tickets" className="brand">
            LorieL <span>Helpdesk</span>
          </NavLink>
          {user && (
            <nav aria-label="Main">
              <ul className="nav-links">
                <li>
                  <NavLink to="/tickets" end>
                    Tickets
                  </NavLink>
                </li>
                <li>
                  <NavLink to="/tickets/new">New ticket</NavLink>
                </li>
                {user.role === 'admin' && (
                  <li>
                    <NavLink to="/admin/users">Users</NavLink>
                  </li>
                )}
              </ul>
            </nav>
          )}
          {user && (
            <div className="user-menu">
              <span className="user-name">
                {user.fullName} <span className="role-tag">{ROLE_LABELS[user.role]}</span>
              </span>
              <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
                Log out
              </button>
            </div>
          )}
        </div>
      </header>
      <main id="main" className="container">
        <Outlet />
      </main>
    </>
  );
}
