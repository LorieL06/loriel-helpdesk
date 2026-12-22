<div align="center">
  <h1> 𝓖𝓪𝔃𝓲 𝓜. 𝓚𝓮𝓶𝓪𝓵 </h1>
</div>

# LorieL Helpdesk

[![CI](https://github.com/LorieL06/loriel-helpdesk/actions/workflows/ci.yml/badge.svg)](https://github.com/LorieL06/loriel-helpdesk/actions/workflows/ci.yml)
[![CodeQL](https://github.com/LorieL06/loriel-helpdesk/actions/workflows/codeql.yml/badge.svg)](https://github.com/LorieL06/loriel-helpdesk/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)

An IT helpdesk ticketing system: employees report problems, technicians pick them up and
resolve them, admins manage accounts. Built as a full-stack TypeScript monorepo with a strong
focus on **secure coding**, **testing** and **DevOps**.

## Features

- **Tickets**: create, list, filter (status, priority, assignee, title search), paginate
- **Ticket detail**: comments and a status timeline built from the audit log
- **Technician actions**: take a ticket, change status and priority
- **Admin panel**: list users, create users, change roles, deactivate accounts
- **Roles (RBAC)**: `user`, `technician`, `admin`, enforced on every API route
- **Authentication**: argon2id passwords, 15-minute JWT access token, refresh token in an
  `HttpOnly; Secure; SameSite=Strict` cookie with rotation, reuse detection and server-side revocation
- **Audit log**: every state change is recorded with actor, request ID and IP
- **Hardening**: Zod validation on every input, Helmet, CORS allowlist, rate limiting,
  body size limit, safe error handler, structured JSON logs with request IDs
- **Ops**: Docker Compose (PostgreSQL + API + nginx), non-root multi-stage images, healthchecks,
  GitHub Actions CI with a PostgreSQL service, CodeQL, Dependabot

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, React Router, plain CSS (responsive, dark mode, accessible) |
| Backend | Node.js 22, Express 5, TypeScript (strict), Zod, jose (JWT), argon2, pino |
| Database | PostgreSQL 16 with the `pg` driver, parameterized SQL, plain SQL migrations |
| Testing | Vitest, Supertest, pg-mem (in-memory Postgres), Testing Library, jsdom |
| Quality | ESLint (typescript-eslint, react-hooks), `tsc --noEmit`, `npm audit` |
| DevOps | Docker, Docker Compose, nginx, GitHub Actions, CodeQL, Dependabot |

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React SPA] -- "HTTPS<br/>/ and /api" --> N[nginx<br/>static files + reverse proxy]
  N -- "/api/*" --> A[Express API<br/>Node.js 22]
  subgraph API[API request pipeline]
    direction TB
    M1[request ID + pino logs] --> M2[helmet + CORS allowlist] --> M3[JSON body limit 20kb]
    M3 --> M4[rate limit on /auth] --> M5[JWT auth + RBAC] --> M6[Zod validation] --> M7[route handler]
  end
  A --- API
  A -- "parameterized SQL" --> P[(PostgreSQL 16)]
```

### Database (ER diagram)

```mermaid
erDiagram
  users ||--o{ tickets : "creates (created_by)"
  users ||--o{ tickets : "is assigned (assignee_id)"
  users ||--o{ ticket_comments : writes
  tickets ||--o{ ticket_comments : has
  users ||--o{ refresh_tokens : owns
  users ||--o{ audit_log : "acts (actor_id)"

  users {
    int id PK
    text email UK
    text full_name
    text password_hash "argon2id"
    text role "user | technician | admin"
    bool is_active
    timestamptz created_at
  }
  tickets {
    int id PK
    text title
    text description
    text category
    text status "open | in_progress | resolved | closed"
    text priority "low | medium | high | critical"
    int created_by FK
    int assignee_id FK
    timestamptz created_at
  }
  ticket_comments {
    int id PK
    int ticket_id FK
    int author_id FK
    text body
    timestamptz created_at
  }
  audit_log {
    int id PK
    int actor_id FK
    text action
    text entity_type
    int entity_id
    jsonb details
    text ip_address
    text request_id
  }
  refresh_tokens {
    int id PK
    int user_id FK
    text token_hash UK "SHA-256"
    text family_id
    timestamptz expires_at
    timestamptz revoked_at
  }
```

## Quick start

### Option A: Docker Compose

```bash
git clone https://github.com/LorieL06/loriel-helpdesk.git
cd loriel-helpdesk
cp .env.example .env          # set POSTGRES_PASSWORD and JWT_ACCESS_SECRET
docker compose up --build -d
# create demo users (local demo only)
docker compose exec -e ALLOW_DEMO_SEED=true api node dist/db/seed.js
```

Open <http://localhost:8080>.

To generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### Option B: without Docker

Requirements: Node.js 22+ and a PostgreSQL 16 database.

```bash
npm ci
cp api/.env.example api/.env  # edit DATABASE_URL and JWT_ACCESS_SECRET; COOKIE_SECURE=false for plain http
npm run migrate:dev -w api    # create tables
npm run seed:dev -w api       # demo users + sample tickets
npm run dev:api               # API on http://localhost:3000
npm run dev:web               # web on http://localhost:5173 (proxies /api to the API)
```

### Demo accounts (local demo only)

These passwords are public and are created only by the seed script. Never use them on a real deployment.

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@helpdesk.local` | `Demo-Admin-2026!` |
| Technician | `tech@helpdesk.local` | `Demo-Tech-2026!` |
| User | `user@helpdesk.local` | `Demo-User-2026!` |

## API

All endpoints are under `/api`. Authenticated routes need `Authorization: Bearer <accessToken>`.
Errors always look like `{ "error": { "code", "message", "details?", "requestId" } }`.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/health` | public | API and database status |
| POST | `/auth/login` | public, rate limited | Email + password → access token, sets refresh cookie |
| POST | `/auth/refresh` | refresh cookie, rate limited | Rotates the refresh token, returns a new access token |
| POST | `/auth/logout` | refresh cookie | Revokes the session server-side |
| GET | `/auth/me` | any role | Current user |
| GET | `/tickets` | any role | List; `status`, `priority`, `assignee` (`me`, `unassigned`, id), `search`, `page`, `pageSize` |
| POST | `/tickets` | any role | Create a ticket |
| GET | `/tickets/:id` | owner or staff | Ticket, comments and timeline |
| PATCH | `/tickets/:id` | technician, admin | Change `status`, `priority`, `assigneeId` |
| POST | `/tickets/:id/comments` | owner or staff | Add a comment |
| GET | `/users/assignable` | technician, admin | Active staff for the assignee dropdown |
| GET | `/users` | admin | List users (`role`, `page`, `pageSize`) |
| POST | `/users` | admin | Create a user |
| PATCH | `/users/:id` | admin | Change `fullName`, `role`, `isActive` |

Example:

```bash
curl -s -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"tech@helpdesk.local","password":"Demo-Tech-2026!"}' \
  http://localhost:3000/api/auth/login
```

## Security design (OWASP Top 10, 2025)

| OWASP risk | How this project handles it |
| --- | --- |
| **A01 Broken Access Control** | `requireRole()` RBAC middleware on every route; ownership checks on tickets and comments; `404` instead of `403` for other users' tickets (no ID probing); admins cannot demote or deactivate themselves; role is re-read from the DB on each request |
| **A02 Security Misconfiguration** | Helmet security headers, `x-powered-by` disabled, CORS allowlist from env, config validated at startup, nginx CSP and headers, non-root read-only containers with dropped capabilities, DB not exposed to the host |
| **A03 Software Supply Chain Failures** | Lockfile + `npm ci`, `npm audit --audit-level=high` in CI, Dependabot for npm and Actions, CodeQL scanning, pinned major versions of actions |
| **A04 Cryptographic Failures** | argon2id password hashing, refresh tokens stored as SHA-256 hashes, 256-bit random tokens, JWT algorithm pinned to HS256 with issuer/audience checks, secrets only from env |
| **A05 Injection** | Only parameterized SQL (`$1, $2, ...`), dynamic filters built from fixed fragments, `LIKE` wildcards escaped; React escapes output and `dangerouslySetInnerHTML` is banned by an ESLint rule |
| **A06 Insecure Design** | Least privilege roles, no public sign-up, short-lived access tokens, refresh rotation with reuse detection, strict input schemas that reject unknown fields (no mass assignment) |
| **A07 Authentication Failures** | Rate limiting on login/refresh, generic login errors and constant-work login (no user enumeration), password policy (12+ characters), server-side logout and revocation, deactivation revokes all sessions |
| **A08 Software or Data Integrity Failures** | Signed JWTs verified on every request, ticket changes and audit rows written in one transaction, CI must pass before merge |
| **A09 Security Logging and Alerting Failures** | `audit_log` for every state change, failed logins and token reuse; structured JSON logs with request IDs; credentials and cookies redacted from logs |
| **A10 Mishandling of Exceptional Conditions** | Central error handler returns generic `500` with a request ID and never leaks stack traces or SQL errors; malformed JSON → `400`, oversized body → `413`; transactions roll back on error |

More details: [SECURITY.md](SECURITY.md).

## Testing

```bash
npm test                 # API (pg-mem, no Docker needed) + web tests
npm run lint             # ESLint
npm run typecheck        # tsc --noEmit in both workspaces
npm run build            # compile API, build web

# API tests against a real PostgreSQL (what CI does):
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/helpdesk_test npm test -w api
```

- **API (63 tests)**: login, refresh rotation, reuse detection and family revocation, expired tokens,
  logout, rate limiting, RBAC forbidden cases, IDOR protection, validation errors, malformed/oversized
  bodies, the full ticket lifecycle, filtering and pagination, SQL injection attempt in search,
  audit log contents, security headers, CORS and request IDs, config validation.
- **Web (15 tests)**: login form, filters, badges, error messages (HTML rendered as text), timeline
  formatting, and the API client (Bearer header, refresh-and-retry, one shared refresh request).
- The API suite runs on **pg-mem** locally and on **real PostgreSQL 16** in CI.

## How it works (in plain words)

1. **Login.** The browser sends email and password. The API finds the user and checks the password
   against its argon2id hash. If it matches, the API returns a short **access token** (valid 15 minutes)
   and sets a **refresh token** in an `HttpOnly` cookie that JavaScript cannot read.
2. **Using the app.** The React app keeps the access token only in memory and sends it in the
   `Authorization` header. For every request the API checks the token's signature, loads the user
   from the database and checks the role (RBAC). Then Zod validates the input before any SQL runs.
3. **Staying logged in.** When the access token expires (or the page is reloaded) the app calls
   `/auth/refresh`. The browser sends the cookie automatically. The API looks up the **hash** of that
   token, marks it as used and gives back a new pair. This is called **rotation**.
4. **Catching stolen tokens.** If someone uses an old refresh token again, the API knows it was
   copied: it revokes every token from that login ("family") and writes an audit entry. Both the
   attacker and the real user must log in again.
5. **Tickets.** A user opens a ticket; a technician assigns it to themselves and changes its status.
   Each change is saved together with an `audit_log` row in one transaction, and the ticket page shows
   these rows as a timeline.
6. **Deployment.** `docker compose up` starts PostgreSQL, the API (which runs migrations first) and
   nginx. nginx serves the React files and forwards `/api` to the API, so everything is one origin.
7. **CI.** Every push runs lint, typecheck, tests against a real PostgreSQL, the build, `npm audit`,
   Docker image builds and CodeQL.

## Project structure

```
loriel-helpdesk/
├── api/                  Express + TypeScript REST API
│   ├── migrations/       Plain SQL migrations
│   ├── src/
│   │   ├── db/           pg pool, transactions, migration runner, seed
│   │   ├── lib/          tokens, passwords, audit log, validation, errors
│   │   ├── middleware/   auth + RBAC, error handler
│   │   ├── routes/       auth, tickets, users, Zod schemas
│   │   ├── app.ts        Express app (middleware pipeline)
│   │   └── server.ts     entry point, graceful shutdown
│   └── test/             Vitest + Supertest
├── web/                  React + Vite SPA, nginx config
├── .github/workflows/    CI and CodeQL
└── docker-compose.yml
```

## Roadmap

- [ ] Email notifications when a ticket is assigned or resolved
- [ ] File attachments (screenshots) with type and size checks
- [ ] SLA timers and overdue highlighting per priority
- [ ] Multi-factor authentication (TOTP) for staff accounts
- [ ] Prometheus metrics and a Grafana dashboard
- [ ] Playwright end-to-end tests
- [ ] Turkish / English UI language switch

## TR

**LorieL Helpdesk**, şirket içi BT destek talepleri için geliştirdiğim bir ticket sistemidir.
Kullanıcılar sorun bildirir, teknisyenler talebi üstlenip durumunu günceller, yöneticiler kullanıcı
ve rolleri yönetir.

- **Teknolojiler:** React + TypeScript (Vite), Node.js + Express + TypeScript, PostgreSQL, Docker, GitHub Actions
- **Güvenlik:** argon2id ile şifre saklama, kısa ömürlü JWT + httpOnly çerezde yenilenen (rotation)
  refresh token, çalınan token tespiti, rol tabanlı yetkilendirme (RBAC), Zod ile girdi doğrulama,
  parametreli SQL, rate limiting, Helmet, CORS izin listesi, her değişiklik için audit log
- **Test:** 63 API testi (pg-mem ve gerçek PostgreSQL), 15 arayüz testi; CI'da lint, tip kontrolü,
  test, build, `npm audit` ve CodeQL
- **Çalıştırma:** `cp .env.example .env` → `docker compose up --build` → <http://localhost:8080>

Demo hesapları yalnızca yerel deneme içindir (yukarıdaki tabloya bakın).

## License

[MIT](LICENSE) © 2026 Bora Doğan
