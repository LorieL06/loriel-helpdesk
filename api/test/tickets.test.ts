import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, setupTestApp, type TestContext, type TestUser } from './helpers.js';

let ctx: TestContext;
let reporter: TestUser;
let tech: TestUser;
let userToken: string;
let techToken: string;

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  ctx = await setupTestApp();
  reporter = await ctx.createUser('user');
  tech = await ctx.createUser('technician');
  userToken = (await login(ctx.app, reporter.email)).accessToken;
  techToken = (await login(ctx.app, tech.email)).accessToken;
});
afterAll(() => ctx.close());

describe('ticket lifecycle', () => {
  let ticketId: number;

  it('a user opens a ticket', async () => {
    const res = await request(ctx.app)
      .post('/api/tickets')
      .set(auth(userToken))
      .send({ title: '  Printer jam on 2nd floor  ', description: 'Paper stuck', category: 'hardware', priority: 'high' });
    expect(res.status).toBe(201);
    expect(res.body.ticket).toMatchObject({
      title: 'Printer jam on 2nd floor', // trimmed by validation
      status: 'open',
      priority: 'high',
      category: 'hardware',
      assignee: null,
      createdBy: { id: reporter.id },
    });
    ticketId = res.body.ticket.id;
  });

  it('a technician takes it and starts working', async () => {
    const res = await request(ctx.app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(techToken))
      .send({ assigneeId: tech.id, status: 'in_progress' });
    expect(res.status).toBe(200);
    expect(res.body.ticket.status).toBe('in_progress');
    expect(res.body.ticket.assignee).toEqual({ id: tech.id, fullName: expect.any(String) });
  });

  it('both sides can comment', async () => {
    const c1 = await request(ctx.app)
      .post(`/api/tickets/${ticketId}/comments`)
      .set(auth(techToken))
      .send({ body: 'Replaced the roller, please test.' });
    const c2 = await request(ctx.app)
      .post(`/api/tickets/${ticketId}/comments`)
      .set(auth(userToken))
      .send({ body: 'Works now, thanks!' });
    expect(c1.status).toBe(201);
    expect(c2.status).toBe(201);
  });

  it('the technician resolves it and lowers the priority', async () => {
    const res = await request(ctx.app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(techToken))
      .send({ status: 'resolved', priority: 'low' });
    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({ status: 'resolved', priority: 'low' });
  });

  it('a no-op update does not write an audit row', async () => {
    const count = async () =>
      Number((await ctx.db.query<{ n: string }>('SELECT COUNT(*) AS n FROM audit_log')).rows[0]?.n);
    const before = await count();
    const res = await request(ctx.app).patch(`/api/tickets/${ticketId}`).set(auth(techToken)).send({ status: 'resolved' });
    expect(res.status).toBe(200);
    expect(await count()).toBe(before);
  });

  it('the detail view shows comments and a status timeline', async () => {
    const res = await request(ctx.app).get(`/api/tickets/${ticketId}`).set(auth(userToken));
    expect(res.status).toBe(200);
    expect(res.body.comments.map((c: { body: string }) => c.body)).toEqual([
      'Replaced the roller, please test.',
      'Works now, thanks!',
    ]);
    expect(res.body.timeline.map((e: { action: string }) => e.action)).toEqual([
      'ticket.created',
      'ticket.updated',
      'ticket.updated',
    ]);
    expect(res.body.timeline[1].details).toMatchObject({
      status: { from: 'open', to: 'in_progress' },
      assigneeId: { from: null, to: tech.id },
    });
    // the timeline is for users, so it must not expose IPs
    expect(JSON.stringify(res.body.timeline)).not.toMatch(/ip_?address/i);
  });

  it('every state change is in the audit log with actor and request id', async () => {
    const { rows } = await ctx.db.query<{
      action: string;
      actor_id: number;
      request_id: string;
      entity_type: string;
    }>("SELECT action, actor_id, request_id, entity_type FROM audit_log WHERE action LIKE 'ticket.%' OR action LIKE 'comment.%' ORDER BY id");
    expect(rows.map((r) => r.action)).toEqual([
      'ticket.created',
      'ticket.updated',
      'comment.created',
      'comment.created',
      'ticket.updated',
    ]);
    expect(rows[0]!.actor_id).toBe(reporter.id);
    expect(rows[1]!.actor_id).toBe(tech.id);
    for (const r of rows) expect(r.request_id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('listing, filtering and pagination', () => {
  beforeAll(async () => {
    const make = (title: string, priority: string) =>
      request(ctx.app).post('/api/tickets').set(auth(userToken)).send({ title, description: 'x', priority });
    await make('VPN keeps dropping', 'critical');
    await make('New monitor request', 'low');
    await make('VPN password expired', 'high');
  });

  it('paginates with total count', async () => {
    const page1 = await request(ctx.app).get('/api/tickets?page=1&pageSize=2').set(auth(techToken));
    const page2 = await request(ctx.app).get('/api/tickets?page=2&pageSize=2').set(auth(techToken));
    expect(page1.body).toMatchObject({ page: 1, pageSize: 2, total: 4 });
    expect(page1.body.data).toHaveLength(2);
    expect(page2.body.data).toHaveLength(2);
    const ids = [...page1.body.data, ...page2.body.data].map((t: { id: number }) => t.id);
    expect(new Set(ids).size).toBe(4);
  });

  it('filters by status and priority', async () => {
    const open = await request(ctx.app).get('/api/tickets?status=open').set(auth(techToken));
    expect(open.body.total).toBe(3);
    const critical = await request(ctx.app).get('/api/tickets?priority=critical').set(auth(techToken));
    expect(critical.body.data.map((t: { title: string }) => t.title)).toEqual(['VPN keeps dropping']);
  });

  it('filters by assignee (me / unassigned / id)', async () => {
    const mine = await request(ctx.app).get('/api/tickets?assignee=me').set(auth(techToken));
    expect(mine.body.total).toBe(1);
    const unassigned = await request(ctx.app).get('/api/tickets?assignee=unassigned').set(auth(techToken));
    expect(unassigned.body.total).toBe(3);
    const byId = await request(ctx.app).get(`/api/tickets?assignee=${tech.id}`).set(auth(techToken));
    expect(byId.body.total).toBe(1);
  });

  it('searches titles case-insensitively', async () => {
    const res = await request(ctx.app).get('/api/tickets?search=vpn').set(auth(techToken));
    expect(res.body.total).toBe(2);
  });

  it('treats SQL in the search box as plain text', async () => {
    const res = await request(ctx.app)
      .get(`/api/tickets?search=${encodeURIComponent("' OR 1=1 --")}`)
      .set(auth(techToken));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });
});
