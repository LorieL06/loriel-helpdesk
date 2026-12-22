export type Role = 'user' | 'technician' | 'admin';
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'medium' | 'high' | 'critical';
export type TicketCategory = 'hardware' | 'software' | 'network' | 'account' | 'other';

export type User = { id: number; email: string; fullName: string; role: Role };
export type AdminUser = User & { isActive: boolean; createdAt: string };

export type Ticket = {
  id: number;
  title: string;
  description: string;
  category: TicketCategory;
  status: TicketStatus;
  priority: TicketPriority;
  createdBy: { id: number; fullName: string };
  assignee: { id: number; fullName: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type Comment = {
  id: number;
  body: string;
  createdAt: string;
  author: { id: number; fullName: string; role: Role };
};

export type TimelineEvent = {
  id: number;
  action: string;
  details: Record<string, unknown>;
  actor: string | null;
  createdAt: string;
};

export type Paginated<T> = { data: T[]; page: number; pageSize: number; total: number };
export type AuthResponse = { accessToken: string; user: User };
