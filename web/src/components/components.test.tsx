import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PriorityBadge, StatusBadge } from './Badges';
import { ErrorMessage } from './ErrorMessage';
import { TicketFilters } from './TicketFilters';
import { ApiError } from '../api/client';

describe('badges', () => {
  it('render readable labels', () => {
    render(
      <>
        <StatusBadge status="in_progress" />
        <PriorityBadge priority="critical" />
      </>,
    );
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.getByText('Critical')).toBeInTheDocument();
    // screen readers also hear what the badge means
    expect(screen.getByText('Priority:', { exact: false })).toHaveClass('visually-hidden');
  });
});

describe('ErrorMessage', () => {
  it('shows field errors from the API in an alert', () => {
    render(<ErrorMessage error={new ApiError(400, 'Validation failed', [{ path: 'title', message: 'Too short' }])} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Validation failed');
    expect(alert).toHaveTextContent('title: Too short');
  });

  it('renders HTML in messages as text, not markup', () => {
    render(<ErrorMessage error={new Error('<img src=x onerror=alert(1)>')} />);
    expect(screen.getByRole('alert').querySelector('img')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('<img src=x onerror=alert(1)>');
  });
});

describe('TicketFilters', () => {
  it('reports status changes and searches', async () => {
    const onChange = vi.fn();
    render(<TicketFilters value={{}} showAssignee onChange={onChange} />);

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'resolved');
    expect(onChange).toHaveBeenLastCalledWith({ status: 'resolved' });

    await userEvent.type(screen.getByLabelText('Search title'), 'vpn');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(onChange).toHaveBeenLastCalledWith({ search: 'vpn' });
  });

  it('hides the assignee filter for regular users', () => {
    render(<TicketFilters value={{}} showAssignee={false} onChange={() => {}} />);
    expect(screen.queryByLabelText('Assignee')).not.toBeInTheDocument();
  });
});
