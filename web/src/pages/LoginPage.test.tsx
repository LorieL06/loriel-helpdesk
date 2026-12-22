import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { AuthContext, type AuthState } from '../auth/AuthContext';
import { LoginPage } from './LoginPage';

function renderLogin(login: AuthState['login']) {
  const value: AuthState = { user: null, status: 'anonymous', login, logout: vi.fn() };
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/tickets" element={<p>Ticket list</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('LoginPage', () => {
  it('validates input before calling the API', async () => {
    const login = vi.fn();
    renderLogin(login);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email and password');
    expect(login).not.toHaveBeenCalled();
  });

  it('logs in and goes to the ticket list', async () => {
    const login = vi.fn().mockResolvedValue(undefined);
    renderLogin(login);
    await userEvent.type(screen.getByLabelText('Email'), 'user@helpdesk.local');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(login).toHaveBeenCalledWith('user@helpdesk.local', 'secret');
    expect(await screen.findByText('Ticket list')).toBeInTheDocument();
  });

  it('shows the server error on bad credentials', async () => {
    const login = vi.fn().mockRejectedValue(new ApiError(401, 'Invalid email or password'));
    renderLogin(login);
    await userEvent.type(screen.getByLabelText('Email'), 'user@helpdesk.local');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });
});
