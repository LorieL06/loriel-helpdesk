import pg from 'pg';
import { newDb } from 'pg-mem';
import request from 'supertest';
import type { Express } from 'express';
import { pino } from 'pino';
import { createApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import type { Database } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { hashPassword } from '../src/lib/password.js';
import type { Role } from '../src/types.js';

/**
 * Database for tests:
 *  - TEST_DATABASE_URL set (CI, or a local Postgres): a real PostgreSQL,
 *    schema dropped and re-created for each test file.
 *  - otherwise: pg-mem, an in-memory PostgreSQL emulation (no Docker needed).
 */
async function createTestDb(): Promise<Database> {
  const url = process.env.TEST_DATABASE_URL;
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    await pool.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    return pool;
  }
  const mem = newDb();
  const { Pool } = mem.adapters.createPg() as { Pool: typeof pg.Pool };
  return new Pool();
}

export const TEST_PASSWORD = 'Correct-Horse-Battery-1';

export type TestContext = {
  app: Express;
  db: Database;
  config: Config;
  createUser: (role: Role, overrides?: { email?: string; isActive?: boolean }) => Promise<TestUser>;
  close: () => Promise<void>;
};

export type TestUser = { id: number; email: string; role: Role };

let counter = 0;

export async function setupTestApp(envOverrides: Record<string, string> = {}): Promise<TestContext> {
  const db = await createTestDb();
  await runMigrations(db);
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://unused',
    JWT_ACCESS_SECRET: 'test-secret-that-is-long-enough-for-hs256-signing',
    CORS_ORIGINS: 'http://localhost:5173',
    AUTH_RATE_LIMIT_MAX: '1000',
    LOG_LEVEL: 'silent',
    ...envOverrides,
  });
  const app = createApp({ config, db, logger: pino({ level: 'silent' }) });

  const passwordHash = await hashPassword(TEST_PASSWORD);
  const createUser: TestContext['createUser'] = async (role, overrides = {}) => {
    counter += 1;
    const email = overrides.email ?? `${role}${counter}@test.local`;
    const { rows } = await db.query<{ id: number }>(
      'INSERT INTO users (email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [email, `Test ${role} ${counter}`, passwordHash, role, overrides.isActive ?? true],
    );
    return { id: rows[0]!.id, email, role };
  };

  return { app, db, config, createUser, close: () => db.end() };
}

/** Pulls the refresh token value out of a Set-Cookie response header. */
export function getRefreshCookie(res: request.Response): string | undefined {
  const raw = res.headers['set-cookie'] as unknown;
  const cookies: string[] = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const cookie = cookies.find((c) => c.startsWith('refresh_token='));
  const value = cookie?.split(';')[0]?.slice('refresh_token='.length);
  return value ? value : undefined;
}

export async function login(app: Express, email: string, password = TEST_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { res, accessToken: res.body.accessToken as string, refreshToken: getRefreshCookie(res) };
}

export async function auditActions(db: Database): Promise<string[]> {
  const { rows } = await db.query<{ action: string }>('SELECT action FROM audit_log ORDER BY id');
  return rows.map((r) => r.action);
}
