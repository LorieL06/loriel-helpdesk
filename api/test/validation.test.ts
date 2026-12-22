import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, setupTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
let token: string;
let adminToken: string;

beforeAll(async () => {
  ctx = await setupTestApp();
  token = (await login(ctx.app, (await ctx.createUser('user')).email)).accessToken;
  adminToken = (await login(ctx.app, (await ctx.createUser('admin')).email)).accessToken;
});
afterAll(() => ctx.close());

describe('input validation', () => {
  it('rejects a login without a valid email', async () => {
    const res = await request(ctx.app).post('/api/auth/login').send({ email: 'not-an-email', password: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.error.details[0].path).toBe('email');
  });

  it('rejects a ticket with a too-short title and an unknown priority', async () => {
    const res = await request(ctx.app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'ab', description: 'ok', priority: 'urgent!!' });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['title', 'priority']));
  });

  it('rejects invalid query parameters', async () => {
    const res = await request(ctx.app).get('/api/tickets?pageSize=5000&status=nope').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
  });

  it('rejects a non-numeric ticket id', async () => {
    const res = await request(ctx.app).get('/api/tickets/abc').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
  });

  it('rejects unknown fields on updates (no mass assignment)', async () => {
    const res = await request(ctx.app)
      .patch('/api/users/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ passwordHash: 'x' });
    expect(res.status).toBe(400);
  });

  it('enforces the password policy when creating users', async () => {
    const res = await request(ctx.app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'new@test.local', fullName: 'New Person', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].message).toMatch(/at least 12/);
  });

  it('rejects duplicate emails with 409', async () => {
    const body = { email: 'dup@test.local', fullName: 'Dup', password: 'a-long-enough-password' };
    const first = await request(ctx.app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send(body);
    expect(first.status).toBe(201);
    const second = await request(ctx.app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send(body);
    expect(second.status).toBe(409);
  });

  it('returns 400 for malformed JSON without leaking internals', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/stack|at .*\.js/);
  });

  it('rejects oversized bodies with 413', async () => {
    const res = await request(ctx.app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'big', description: 'x'.repeat(50_000) });
    expect(res.status).toBe(413);
  });
});

describe('HTTP hardening', () => {
  it('health endpoint reports database status', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'ok' });
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('returns a request id and reuses a safe incoming one', async () => {
    const generated = await request(ctx.app).get('/api/health');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const given = await request(ctx.app).get('/api/health').set('X-Request-Id', 'abc12345-trace');
    expect(given.headers['x-request-id']).toBe('abc12345-trace');
    const unsafe = await request(ctx.app).get('/api/health').set('X-Request-Id', '<script>');
    expect(unsafe.headers['x-request-id']).not.toBe('<script>');
  });

  it('allows CORS only for allow-listed origins', async () => {
    const ok = await request(ctx.app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const evil = await request(ctx.app).get('/api/health').set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers unknown routes with JSON 404', async () => {
    const res = await request(ctx.app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
