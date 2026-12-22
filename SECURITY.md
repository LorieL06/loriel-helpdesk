# Security Policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.
Use GitHub's private vulnerability reporting instead:
**Security → Report a vulnerability** on this repository.

Include the affected endpoint or file, steps to reproduce and the impact you expect.
I aim to answer within 7 days and to publish a fix and a short advisory once it is resolved.

## Supported versions

Only the latest commit on `main` receives security fixes.

## How secrets are handled

- No secret is committed. `.env` files are git-ignored; `.env.example` files contain placeholders only.
- All configuration is validated at startup (`api/src/config.ts`). The API refuses to start if
  `JWT_ACCESS_SECRET` is shorter than 32 characters, and in production it also refuses the
  example value.
- The demo passwords created by `npm run seed` are **public and for local demos only**. The seed
  script refuses to run with `NODE_ENV=production` unless `ALLOW_DEMO_SEED=true` is set on purpose.
- Authorization headers, cookies and `Set-Cookie` headers are redacted from logs.

## How authentication works

| Item | Implementation |
| --- | --- |
| Password storage | argon2id (19 MiB memory, 2 iterations, OWASP recommended parameters) |
| Login timing | A dummy hash is verified for unknown emails, so timing does not reveal which emails exist |
| Access token | JWT, HS256, 15 minutes, checked for issuer, audience and algorithm; kept in browser memory only |
| Refresh token | 256-bit random value in an `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` cookie |
| Refresh storage | Only the SHA-256 hash is stored in `refresh_tokens` |
| Rotation | Every refresh revokes the old token and issues a new one in the same "family" |
| Reuse detection | Presenting an already-rotated token revokes the whole family and writes an audit event |
| Logout | Revokes the family server-side and clears the cookie |
| Account changes | The user and role are re-read from the database on every request, so deactivation and role changes apply immediately; deactivation also revokes all refresh tokens |
| Brute force | Rate limit on `/api/auth/login` and `/api/auth/refresh` per client IP |

## Authorization

Role-based access control (`user`, `technician`, `admin`) is enforced on the server for every route.
Regular users get `404` for tickets they do not own, so ticket IDs cannot be probed.
The web UI hides pages by role only for convenience; it is never the security boundary.

## Audit log

Every state change (login, failed login, refresh, token reuse, logout, ticket created/updated,
comment created, user created/updated) is written to `audit_log` with the actor, request ID and
client IP. Ticket changes and their audit rows are written in the same database transaction.
