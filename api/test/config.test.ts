import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost/db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
};

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    const c = loadConfig(base);
    expect(c.cookieSecure).toBe(true);
    expect(c.accessTokenTtlSeconds).toBe(900);
    expect(c.corsOrigins).toEqual(['http://localhost:5173']);
  });

  it('parses a comma-separated CORS allowlist', () => {
    const c = loadConfig({ ...base, CORS_ORIGINS: 'https://a.example, https://b.example' });
    expect(c.corsOrigins).toEqual(['https://a.example', 'https://b.example']);
  });

  it('refuses to start with a short JWT secret', () => {
    expect(() => loadConfig({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('refuses to start without a database URL', () => {
    expect(() => loadConfig({ JWT_ACCESS_SECRET: base.JWT_ACCESS_SECRET })).toThrow(/DATABASE_URL/);
  });

  it('refuses the example secret in production', () => {
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'production', JWT_ACCESS_SECRET: 'change-me-to-a-long-random-string-at-least-32-chars' }),
    ).toThrow(/example value/);
  });
});
