import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import type { Role } from '../api/types';
import { useAuth } from '../auth/useAuth';

/**
 * Hides pages from users who are not logged in or lack the role.
 * This is only for UX: the API enforces the same rules on every request.
 */
export function ProtectedRoute({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <p className="muted">Loading…</p>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="alert alert-error" role="alert">
        You do not have access to this page.
      </div>
    );
  }
  return <>{children}</>;
}
