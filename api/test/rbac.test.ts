import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, setupTestApp, type TestContext, type TestUser } from './helpers.js';

let ctx: TestContext;
let alice: TestUser;
let bob: TestUser;
let tech: TestUser;
let admin: TestUser;
const tokens: Record<string, string> = {};
let aliceTicketId: number;

const as = (who: string) => ({
  get: (url: string) => request(ctx.app).get(url).set('Authorization', `Bearer ${tokens[who]}`),
  post: (url: string) => request(ctx.app).post(url).set('Authorization', `Bearer ${tokens[who]}`),
  patch: (url: string) => request(ctx.app).patch(url).set('Authorization', `Bearer ${tokens[who]}`),
});

beforeAll(async () => {
  ctx = await setupTestApp();
  alice = await ctx.createUser('user');
  bob = await ctx.createUser('user');
  tech = await ctx.createUser('technician');
  admin = await ctx.createUser('admin');
  for (const [name, u] of Object.entries({ alice, bob, tech, admin })) {
    tokens[name] = (await login(ctx.app, u.email)).accessToken;
  }
  const res = await as('alice').post('/api/tickets').send({ title: 'Laptop will not boot', description: 'Black screen' });
  aliceTicketId = res.body.ticket.id;
});
afterAll(() => ctx.close());

describe('ticket visibility', () => {
  it('a user only sees their own tickets in the list', async () => {
    await as('bob').post('/api/tickets').send({ title: 'Mouse broken', description: 'Left click' });
    const res = await as('alice').get('/api/tickets');
    expect(res.status).toBe(200);
    expect(res.body.data.every((t: { createdBy: { id: number } }) => t.createdBy.id === alice.id)).toBe(true);
  });

  it("returns 404 (not 403) for another user's ticket to avoid ID probing", async () => {
    expect((await as('bob').get(`/api/tickets/${aliceTicketId}`)).status).toBe(404);
  });

  it("forbids commenting on another user's ticket", async () => {
    const res = await as('bob').post(`/api/tickets/${aliceTicketId}/comments`).send({ body: 'hi' });
    expect(res.status).toBe(404);
  });

  it('technicians see every ticket', async () => {
    const res = await as('tech').get('/api/tickets');
    expect(res.body.total).toBe(2);
  });
});

describe('ticket actions', () => {
  it('users cannot change status', async () => {
    const res = await as('alice').patch(`/api/tickets/${aliceTicketId}`).send({ status: 'closed' });
    expect(res.status).toBe(403);
  });

  it('technicians cannot assign a ticket to someone else', async () => {
    const res = await as('tech').patch(`/api/tickets/${aliceTicketId}`).send({ assigneeId: admin.id });
    expect(res.status).toBe(403);
  });

  it('technicians can assign a ticket to themselves', async () => {
    const res = await as('tech').patch(`/api/tickets/${aliceTicketId}`).send({ assigneeId: tech.id });
    expect(res.status).toBe(200);
    expect(res.body.ticket.assignee.id).toBe(tech.id);
  });

  it('admins cannot assign a ticket to a regular user', async () => {
    const res = await as('admin').patch(`/api/tickets/${aliceTicketId}`).send({ assigneeId: bob.id });
    expect(res.status).toBe(400);
  });
});

describe('user administration', () => {
  it('users and technicians cannot list users', async () => {
    expect((await as('alice').get('/api/users')).status).toBe(403);
    expect((await as('tech').get('/api/users')).status).toBe(403);
  });

  it('regular users cannot see the assignable staff list', async () => {
    expect((await as('alice').get('/api/users/assignable')).status).toBe(403);
    expect((await as('tech').get('/api/users/assignable')).status).toBe(200);
  });

  it('non-admins cannot create users or change roles', async () => {
    const create = await as('tech')
      .post('/api/users')
      .send({ email: 'evil@test.local', fullName: 'Evil', password: 'long-enough-password', role: 'admin' });
    expect(create.status).toBe(403);
    expect((await as('alice').patch(`/api/users/${alice.id}`).send({ role: 'admin' })).status).toBe(403);
  });

  it('admins can list users and never receive password hashes', async () => {
    const res = await as('admin').get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(4);
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|password/i);
  });

  it('admins cannot demote or deactivate themselves', async () => {
    const res = await as('admin').patch(`/api/users/${admin.id}`).send({ role: 'user' });
    expect(res.status).toBe(400);
  });

  it('a role change takes effect immediately, even with an old token', async () => {
    const promote = await as('admin').patch(`/api/users/${bob.id}`).send({ role: 'technician' });
    expect(promote.status).toBe(200);
    // bob's existing token still says role=user, but the server re-reads the role.
    expect((await as('bob').get('/api/users/assignable')).status).toBe(200);
  });

  it('a deactivated user is locked out immediately and their sessions are revoked', async () => {
    const victim = await ctx.createUser('user');
    const session = await login(ctx.app, victim.email);
    const res = await as('admin').patch(`/api/users/${victim.id}`).send({ isActive: false });
    expect(res.status).toBe(200);

    const me = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${session.accessToken}`);
    expect(me.status).toBe(401);
    const refreshed = await request(ctx.app)
      .post('/api/auth/refresh')
      .set('Cookie', `refresh_token=${session.refreshToken}`);
    expect(refreshed.status).toBe(401);
  });
});
