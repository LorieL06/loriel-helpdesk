import { z } from 'zod';
import { ROLES, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES } from '../types.js';

export const idParam = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

export const pagination = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export const ticketListQuery = z.object({
  ...pagination,
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  // "me", "unassigned" or a numeric user id
  assignee: z
    .union([z.literal('me'), z.literal('unassigned'), z.coerce.number().int().positive()])
    .optional(),
  search: z.string().trim().min(1).max(100).optional(),
});

export const createTicketBody = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(1).max(5000),
  category: z.enum(TICKET_CATEGORIES).default('other'),
  priority: z.enum(TICKET_PRIORITIES).default('medium'),
});

export const updateTicketBody = z
  .object({
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    assigneeId: z.number().int().positive().nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'Provide at least one field to update' });

export const createCommentBody = z.object({
  body: z.string().trim().min(1).max(2000),
});

const password = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters');

export const userListQuery = z.object({
  ...pagination,
  role: z.enum(ROLES).optional(),
});

export const createUserBody = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  fullName: z.string().trim().min(2).max(100),
  password,
  role: z.enum(ROLES).default('user'),
});

export const updateUserBody = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'Provide at least one field to update' });
