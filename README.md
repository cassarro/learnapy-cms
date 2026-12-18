# Learnapy Content Studio

Headless educational CMS for creating, reviewing and publishing curriculum-aligned learning content
(`cms.learnapy.com`). It is independent of the Learnapy Learning App (`app.learnapy.com`), which will consume
published content through a versioned Content Delivery API. The Studio stores **no learner data**.

**Status: Phase 1 — Foundation.** Sign-in, roles and permissions, server-side authorisation, admin shell,
workspace members, audit log and platform organisation management work locally against the Firebase Emulator
Suite. Curriculum, content, review, publishing, AI and analytics modules are shown as *Planned*.
See [`docs/IMPLEMENTATION-ROADMAP.md`](docs/IMPLEMENTATION-ROADMAP.md).

## Prerequisites

| Tool | Version | Why |
| --- | --- | --- |
| Node.js | **24.12+** (`.nvmrc`) | Firebase JS SDK 13 requires Node ≥ 24.12 |
| npm | 11+ (ships with Node 24) | Workspaces |
| Java | **25+** | Required by `firebase-tools` 16 to run the emulators |

No Firebase account, cloud project or credentials are needed for local development. `firebase-tools` is a
dev dependency (use `npx firebase ...`; no global install required).

## Quick start

```bash
npm ci
npx playwright install chromium   # only needed for e2e tests
npm run dev
```

`npm run dev` starts, in one terminal:

| Process | URL |
| --- | --- |
| Admin web (Vite) | http://localhost:5173 (port: `ADMIN_WEB_PORT`) |
| Content API | http://127.0.0.1:8081 (`/healthz`, `/readyz`, `/v1/*`; also proxied at `/api` by Vite) |
| Content worker | http://127.0.0.1:8082 (`/healthz`, `/readyz`) |
| Firebase Emulator UI | http://127.0.0.1:4000 |
| Auth / Firestore / Storage emulators | 9099 / 8085 / 9199 |

It also seeds **synthetic** data once the emulators are ready. Emulator data is in-memory and is lost when the
emulators stop; re-run `npm run seed` (or `npm run seed -- --reset` to wipe first) at any time.

To run the pieces separately: `npm run emulators`, `npm run seed`, `npm run dev:api`, `npm run dev:worker`, `npm run dev:web`.

### Synthetic accounts (emulator only)

All passwords: `Studio-Local-Only-1` (meaningless outside the Auth emulator).

| Email | Access |
| --- | --- |
| `admin@learnapy.test` | Platform Administrator (all organisations and workspaces) |
| `manager@learnapy.test` | Curriculum Manager — *Primary Mathematics (Synthetic)* |
| `creator@learnapy.test` | Content Creator — *Primary Mathematics* |
| `educator@learnapy.test` | Educator — *Primary Mathematics* |
| `reviewer@learnapy.test` | Content Reviewer — *Primary Mathematics* |
| `publisher@learnapy.test` | Publisher — organisation-wide (*Synthetic Demo Organisation*) |
| `noaccess@learnapy.test` | Signed-in user with **no** Studio access (sees "No access yet") |
| `unverified@learnapy.test` | Email not verified (blocked until verified) |

Password-reset emails are not sent by the emulator; the reset link appears in the Emulator UI (Authentication tab)
and in the emulator log.

## Commands

| Task | Command |
| --- | --- |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| Unit tests | `npm test` |
| Auth/authz + Firestore/Storage rules tests (starts emulators) | `npm run test:integration` |
| End-to-end tests (starts emulators, API and web) | `npm run test:e2e` |
| Production build | `npm run build` |

`test:integration` and `test:e2e` start their own emulators via `firebase emulators:exec`, so stop `npm run dev`
first (they use the same ports). E2E screenshots are written to `tests/e2e/.artifacts/`.

## Repository layout

```
apps/admin-web/            React + Vite admin SPA (Firebase Auth client only)
services/content-api/      Express API: authn, authz, validation, audit (Cloud Run)
services/content-worker/   Task worker skeleton for Cloud Tasks (Cloud Run, internal)
packages/domain/           Roles, permissions, policy, entities (pure TypeScript)
packages/content-contracts/ Versioned Zod API contracts and error envelope
packages/server-core/      Shared server runtime: env validation, logging, correlation IDs, errors, Firebase Admin
packages/ui/               Learnapy brand tokens and accessible UI primitives (shadcn/ui pattern)
infrastructure/            Firebase rules/indexes, environment templates, deployment notes
scripts/                   Emulator seed (synthetic data)
tests/                     Emulator integration tests and Playwright e2e
docs/                      Product, architecture, domain, security, roadmap, implementation log
```

## Configuration

- Services validate their environment at start-up and exit on invalid config. Local defaults live in
  `services/*/.env.example`; override with `services/*/.env.local` (git-ignored).
- The web app reads only public `VITE_*` values. `apps/admin-web/.env.emulator` (committed, emulator-only values) is
  used by `npm run dev` and `npm run build`. Real environments use `.env.dev|staging|prod` (git-ignored) created from
  `apps/admin-web/.env.example`, built with `npm run build:staging -w @learnapy/admin-web` etc.
- Safety rails: local/test configs must use a `demo-` project with emulators; staging/prod refuse emulator hosts.
  See [`infrastructure/environments/README.md`](infrastructure/environments/README.md).

## Security model (summary)

Firebase ID tokens are verified server-side (including revocation) on every `/v1` request; CMS roles live in the
CMS Firestore (not in shared Auth custom claims) and are evaluated per workspace/organisation; Firestore and Storage
rules deny all client access. Full details: [`docs/SECURITY-MODEL.md`](docs/SECURITY-MODEL.md).

## Documentation

[Product strategy](docs/PRODUCT-STRATEGY.md) · [Architecture](docs/ARCHITECTURE.md) · [Domain model](docs/DOMAIN-MODEL.md) ·
[Security model](docs/SECURITY-MODEL.md) · [Design system](docs/DESIGN-SYSTEM.md) · [Roadmap](docs/IMPLEMENTATION-ROADMAP.md) ·
[Implementation log](docs/IMPLEMENTATION-LOG.md) · [Agent guidance](AGENTS.md)

## Troubleshooting

- **`firebase-tools no longer supports Java version before 25`** — install JDK 25+ and make it the default `java`.
- **Port already in use** — stop other emulator/dev processes; emulator ports are fixed in `firebase.json`, service ports in `services/*/.env.example`.
- **Admin web port clash / `localhost:5173` opens a different app** — the Vite dev server binds `localhost`
  (usually `[::1]` first on Node 24) with a strict port, so if another dev server already holds that address,
  `npm run dev:web` fails with `EADDRINUSE` instead of starting on `127.0.0.1` while the browser silently
  reaches the other app. Stop the other server, or pick another port for the whole stack:
  `ADMIN_WEB_PORT=5180 npm run dev`. The dev script derives the API's `CORS_ORIGINS`
  (`http://localhost:$ADMIN_WEB_PORT`) from the same variable, and `npm run test:e2e` honours it too.
- **"No access yet" after sign-in** — the account has no membership; sign in as `admin@learnapy.test` and add it under Settings → Members.
