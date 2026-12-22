import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../src/lib/tokens.js';
import { auditActions, getRefreshCookie, login, setupTestApp, type TestContext, type TestUser } from './helpers.js';

let ctx: TestContext;
let user: TestUser;

beforeAll(async () => {
  ctx = await setupTestApp();
  user = await ctx.createUser('user');
});
afterAll(() => ctx.close());

const refresh = (token: string) =>
  request(ctx.app).post('/api/auth/refresh').set('Cookie', `refresh_token=${token}`);

describe('POST /api/auth/login', () => {
  it('returns an access token and sets a hardened refresh cookie', async () => {
    const { res } = await login(ctx.app, user.email);
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toEqual({ id: user.id, email: user.email, fullName: expect.any(String), role: 'user' });
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('refresh_token='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/auth/i);
  });

  it('stores only a hash of the refresh token', async () => {
    const { refreshToken } = await login(ctx.app, user.email);
    const plain = await ctx.db.query('SELECT 1 FROM refresh_tokens WHERE token_hash = $1', [refreshToken]);
    const hashed = await ctx.db.query('SELECT 1 FROM refresh_tokens WHERE token_hash = $1', [hashToken(refreshToken!)]);
    expect(plain.rows).toHaveLength(0);
    expect(hashed.rows).toHaveLength(1);
  });

  it('accepts the email case-insensitively', async () => {
    const { res } = await login(ctx.app, user.email.toUpperCase());
    expect(res.status).toBe(200);
  });

  it('rejects a wrong password with a generic message and audits it', async () => {
    const { res } = await login(ctx.app, user.email, 'wrong-password');
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
    expect(await auditActions(ctx.db)).toContain('auth.login_failed');
  });

  it('gives the same answer for an unknown email (no user enumeration)', async () => {
    const { res } = await login(ctx.app, 'nobody@test.local');
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
  });

  it('rejects inactive users', async () => {
    const inactive = await ctx.createUser('user', { isActive: false });
    const { res } = await login(ctx.app, inactive.email);
    expect(res.status).toBe(401);
  });
});

describe('GET /api/auth/me', () => {
  it('requires a bearer token', async () => {
    expect((await request(ctx.app).get('/api/auth/me')).status).toBe(401);
  });

  it('rejects a tampered token', async () => {
    const { accessToken } = await login(ctx.app, user.email);
    const tampered = `${accessToken.slice(0, -4)}AAAA`;
    const res = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${tampered}`);
    expect(res.status).toBe(401);
  });

  it('returns the current user', async () => {
    const { accessToken } = await login(ctx.app, user.email);
    const res = await request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);
  });
});

describe('POST /api/auth/refresh (rotation)', () => {
  it('fails without a cookie', async () => {
    expect((await request(ctx.app).post('/api/auth/refresh')).status).toBe(401);
  });

  it('fails with an unknown token', async () => {
    expect((await refresh('not-a-real-token')).status).toBe(401);
  });

  it('issues a new access token and a new refresh token', async () => {
    const first = await login(ctx.app, user.email);
    const res = await refresh(first.refreshToken!);
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    const rotated = getRefreshCookie(res);
    expect(rotated).toBeDefined();
    expect(rotated).not.toBe(first.refreshToken);

    // the new refresh token works too
    const again = await refresh(rotated!);
    expect(again.status).toBe(200);
    expect(await auditActions(ctx.db)).toContain('auth.refresh');
  });

  it('detects reuse of a rotated token and revokes the whole family', async () => {
    const { refreshToken: original } = await login(ctx.app, user.email);
    const rotated = getRefreshCookie(await refresh(original!))!;

    // Attacker replays the old (already rotated) token.
    const reuse = await refresh(original!);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.message).toMatch(/reuse detected/i);

    // The legitimate, newer token is revoked as well.
    expect((await refresh(rotated)).status).toBe(401);
    expect(await auditActions(ctx.db)).toContain('auth.refresh_reuse_detected');
  });

  it('rejects an expired refresh token', async () => {
    const { refreshToken } = await login(ctx.app, user.email);
    await ctx.db.query(
      "UPDATE refresh_tokens SET expires_at = NOW() - INTERVAL '1 day' WHERE token_hash = $1",
      [hashToken(refreshToken!)],
    );
    expect((await refresh(refreshToken!)).status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the session server-side and clears the cookie', async () => {
    const { refreshToken } = await login(ctx.app, user.email);
    const res = await request(ctx.app).post('/api/auth/logout').set('Cookie', `refresh_token=${refreshToken}`);
    expect(res.status).toBe(204);
    expect(String(res.headers['set-cookie'])).toMatch(/refresh_token=;/);

    expect((await refresh(refreshToken!)).status).toBe(401);
    expect(await auditActions(ctx.db)).toContain('auth.logout');
  });

  it('is safe to call without a cookie', async () => {
    expect((await request(ctx.app).post('/api/auth/logout')).status).toBe(204);
  });
});

describe('rate limiting', () => {
  it('blocks repeated login attempts', async () => {
    const limited = await setupTestApp({ AUTH_RATE_LIMIT_MAX: '3' });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) {
        const res = await request(limited.app).post('/api/auth/login').send({ email: 'x@test.local', password: 'nope' });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([401, 401, 401, 429]);
    } finally {
      await limited.close();
    }
  });
});
