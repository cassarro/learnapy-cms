# Learnapy Content Studio — Architecture

Status: Phase 2 (curriculum intelligence added). Source of truth for later phases. The curriculum engine's own design is in [`CURRICULUM-ENGINE.md`](CURRICULUM-ENGINE.md).

## 1. Overview

```
                 cms.learnapy.com (Firebase Hosting)
 ┌───────────────────────────────────────────────────────────┐
 │ apps/admin-web  (React + Vite SPA, Firebase Auth client)  │
 └──────────────┬────────────────────────────────────────────┘
                │ HTTPS, same origin: /api/**  (Hosting rewrite → Cloud Run)
                │ Authorization: Bearer <Firebase ID token>
                ▼
 ┌───────────────────────────┐      Cloud Tasks (Phase 6)     ┌──────────────────────────┐
 │ services/content-api      │ ── Firestore job queue ──────▶ │ services/content-worker  │
 │ Cloud Run, Express, Zod   │                                │ Cloud Run, internal only │
 │ Firebase Admin SDK        │                                │ Firebase Admin SDK       │
 └───────┬──────────┬────────┘                                └──────────┬───────────────┘
         │          │                                                    │
         ▼          ▼                                                    ▼
   Firestore    Cloud Storage                                       Firestore / Storage
   (CMS data)   (media, published snapshots)

 Learnapy Learning App backend  ──▶  Delivery API /delivery/v1 on content-api
   (approved curriculum since Phase 2; published content releases in Phase 5)

 content-worker ──▶ official curriculum sources (HTTPS, allow-listed hosts, only where automated access is permitted)
```

- **Browser** holds only the public Firebase web config and the user's ID token. It uses **Firebase Auth only**; it has no direct Firestore or Storage access (rules deny everything for clients).
- **content-api** is the single entry point for Studio data. It verifies ID tokens, resolves the caller's memberships from Firestore, evaluates permissions, validates input with shared Zod contracts, writes audit events.
- **content-worker** runs asynchronous and long jobs. Since Phase 2 it runs the curriculum pipeline (source sync, extraction, change detection, alignment impact, coverage) from a durable Firestore job queue, with an in-process poller and scheduler tick locally and a Cloud Tasks-compatible `POST /tasks/curriculum.run-job` endpoint for production. AI generation, media processing and publishing arrive in later phases.
- **packages/curriculum-engine** (Phase 2) holds all curriculum logic. It is server-only and shared by the API, the worker and the seed, so there is no separate curriculum service.

## 2. Repository layout (npm workspaces)

| Path | Purpose |
| --- | --- |
| `apps/admin-web` | React 19 + TS + Vite SPA, Tailwind v4, shadcn-style components, React Router, TanStack Query. |
| `services/content-api` | Express 5 HTTP API (Cloud Run). |
| `services/content-worker` | Express 5 task worker (Cloud Run, internal ingress). |
| `packages/domain` | Pure domain: roles, permissions, policy evaluation, entity schemas. No I/O. |
| `packages/content-contracts` | Versioned API contracts (Zod schemas + inferred types), error envelope, headers. Shared by web, API, and later the Learning App. |
| `packages/ui` | Design tokens + accessible UI primitives (shadcn/ui pattern on Radix). |
| `packages/curriculum-engine` | Server-only curriculum engine: source registry and adapters, SSRF-safe fetch, text extraction, layout-profile interpreter behind an AI provider interface, grounding, change detection, job queue, event outbox, alignment impact and coverage. Registry entries and official excerpt fixtures live beside it. |
| `packages/server-core` | Server runtime kit shared by both services: env validation, structured logging, correlation IDs, error handling, Firebase Admin init. **Justification:** avoids duplicating security-critical plumbing in two services. |
| `infrastructure/` | Firebase rules/indexes, per-environment config templates, deployment notes. |
| `tests/` | Cross-service integration (emulator auth/authz, rules) and Playwright e2e. |
| `docs/` | This documentation set. |

### Build/resolution strategy

Workspace packages expose a custom export condition `@learnapy/source` pointing at TypeScript source. Vite, Vitest, `tsx` and `tsc --noEmit` resolve that condition, so local dev and tests need no pre-build. Production builds (`tsconfig.build.json`) ignore it and resolve the compiled `dist/` output, which is what Cloud Run containers run.

## 3. Runtime components

### 3.1 admin-web
- Routes: `/sign-in`, `/forgot-password`, `/w/:workspaceId/<module>` (including `curriculum/:tab?` and `objectives/:objectiveId?`), `/platform/organisations`, and `/platform/curriculum/:tab?` and `/platform/objectives/:objectiveId?` for platform curriculum staff, who may have no workspace membership. The curriculum pages are lazy-loaded route chunks.
- Auth: Firebase Auth email/password, `browserSessionPersistence` (session ends when the browser session ends). Tokens refreshed by the SDK; every API call sends a fresh ID token.
- Server state: TanStack Query against `/api/v1/*`. The workspace is part of the URL for deep-linkable, scope-explicit navigation.
- Config: `VITE_*` variables validated with Zod at startup. Only public values are allowed in `VITE_*` (see `SECURITY-MODEL.md`).

### 3.2 content-api
Middleware order: `helmet` → correlation ID → request logger → CORS allowlist → JSON body (100 kB limit) → routes → 404 → error handler.

| Endpoint | Auth | Permission |
| --- | --- | --- |
| `GET /healthz` | none | liveness, no dependencies |
| `GET /readyz` | none | checks Firestore connectivity |
| `GET /v1/me` | token | any active membership or platform admin |
| `GET /v1/workspaces/:id` | token | `workspace.read` |
| `GET /v1/workspaces/:id/members` | token | `members.read` |
| `POST /v1/workspaces/:id/members` (by email of an existing Auth user) | token | `members.manage` |
| `PUT /v1/workspaces/:id/members/:uid` | token | `members.manage` |
| `DELETE /v1/workspaces/:id/members/:uid` | token | `members.manage` |
| `GET /v1/workspaces/:id/audit-events` | token | `audit.read` |
| `GET /v1/platform/organisations` | token | `platform.manage` |
| `POST /v1/platform/organisations` | token | `platform.manage` |
| `POST /v1/platform/organisations/:orgId/workspaces` | token | `platform.manage` |

Phase 2 adds the curriculum admin routes (`/v1/curriculum/admin/*`, platform permissions), canonical read routes (`/v1/curriculum/*`), organisation alignment and coverage routes (`/v1/workspaces/:id/...`) and the server-to-server Delivery API (`/delivery/v1/*`). The full list, with permissions, is in `CURRICULUM-ENGINE.md` §11. The upload route alone accepts a raw body up to `CURRICULUM_MAX_DOCUMENT_BYTES`.

All `/v1` routes are also served under `/api/v1` so the Hosting rewrite needs no path rewriting.

Layers: `routes` (HTTP + validation) → `services/authorization` (policy) → `repositories` (Firestore). Repositories are interfaces so policy and route logic are unit-testable without emulators.

### 3.3 content-worker
- `GET /healthz`, `GET /readyz`, `POST /tasks/:taskType`.
- Task envelope contract (`taskId`, `taskType`, `workspaceId`, `requestedBy`, `payload`, `attempt`) validated with Zod. Unknown task types return `404 TASK_TYPE_NOT_REGISTERED`. Phase 2 registers `curriculum.run-job`, which runs one job from `curriculumJobs` by ID.
- Local and dev: `CURRICULUM_JOB_POLL_INTERVAL_MS` and `SCHEDULER_INTERVAL_SECONDS` enable an in-process poller and scheduler tick. Both default to off, so production relies on Cloud Tasks and Cloud Scheduler (not provisioned yet).
- Production: Cloud Run ingress `internal`, `--no-allow-unauthenticated`, invoked only by Cloud Tasks with an OIDC token for a dedicated service account.

## 4. Data storage

- **Firestore** (Native mode). Recommended: a **named database** (e.g. `learnapy-cms`) in the shared Firebase project, or a separate GCP project — see §8. Configured via `FIRESTORE_DATABASE_ID`.
- **Cloud Storage**: official curriculum document snapshots by SHA-256 (`curriculum-snapshots/`, Phase 2), media (Phase 3) and published snapshots (Phase 5). Client access denied; signed URLs issued by the API when needed.
- Collections and fields: see `DOMAIN-MODEL.md`.

## 5. Environments

| Env | Firebase project | Notes |
| --- | --- | --- |
| `local` | `demo-learnapy-cms` (emulators only) | `demo-` prefix guarantees no real cloud resources are touched. |
| `dev` | TBD (`learnapy-cms-dev`) | Not provisioned. |
| `staging` | TBD (`learnapy-cms-staging`) | Not provisioned. |
| `prod` | TBD (`learnapy-cms-prod` or shared Learnapy project + named DB) | Not provisioned. |

Per-environment templates live in `infrastructure/environments/`. Services validate env at boot and **refuse to start** with emulator variables when `APP_ENV` is `staging` or `prod`.

## 6. Observability

- Structured JSON logs (pino) with a Cloud Logging-compatible `severity` field, `correlationId`, and `logging.googleapis.com/trace` when `X-Cloud-Trace-Context` is present.
- Correlation ID: accepts a well-formed inbound `X-Correlation-Id`, otherwise generates a UUID; echoed in the response header and in every error body.
- Health: `/healthz` (process alive) and `/readyz` (Firestore reachable) for Cloud Run startup/liveness probes.
- Audit log: security-relevant actions are written to `auditEvents` (see `SECURITY-MODEL.md` §7).

## 7. Content delivery and API contract strategy

### 7.1 Versioning
- **Studio API**: path-versioned `/v1/...`. Within a major version only **additive, backwards-compatible** changes (new optional fields, new endpoints). Breaking changes create `/v2` and the old major is supported for a published deprecation window, signalled with `Deprecation` and `Sunset` response headers.
- **Content Delivery API**: separate path namespace `/delivery/v1/...`, separately versioned from the Studio API, because its consumers (the PWA, future partners) upgrade on different schedules.
- **Content schemas**: every published payload carries `schemaVersion` (semver) per content type (e.g. `activity.multiple-choice@1.2.0`). Renderers in the Learning App declare which major versions they support; the publisher refuses to publish a release containing unsupported majors.
- **Contracts as code**: `packages/content-contracts` is the single definition (Zod) for request/response shapes. Phase 5 adds generated OpenAPI and JSON Schema artefacts, and contract tests run in CI to block breaking changes (schema diff against the last released contract).

### 7.2 How the Learnapy PWA consumes content (no CMS DB access)
1. Publishers create an immutable **release** (Phase 5): a snapshot of approved content versions for a workspace/curriculum.
2. The publish job (worker) writes the release as JSON documents to Cloud Storage (`published/{workspaceId}/{releaseId}/...`) and a manifest, and marks the release current.
3. The Learning App reads through the **Content Delivery API** (`GET /delivery/v1/curricula`, `/releases/current`, `/objectives/:id/content`, ...), which only serves *published* data. ETags + long cache headers; immutable release URLs are CDN-cacheable and suitable for PWA offline caching.
4. **Authentication of the consumer**, in order of preference:
   - Learning App backend → Delivery API using Google-signed OIDC service-account tokens (service-to-service), with the PWA fetching from its own backend; or
   - PWA → Delivery API directly with the learner's Firebase ID token from the shared Auth project **plus Firebase App Check**. The Delivery API only checks "valid Learnapy app user/app instance" and entitlement claims supplied by the Learning App; it never stores learner identifiers beyond transient request logs.
5. The Learning App never receives Studio credentials, never reads CMS Firestore, and the CMS never receives progress data.

## 8. Identity: shared users, separate permissions

- The Studio can use the **same Firebase Auth project** as the Learning App (single sign-on for educators who use both) or its own project; the API only needs `FIREBASE_PROJECT_ID` to verify tokens.
- CMS authorisation **does not use Firebase custom claims**, because custom claims set on a shared Auth project would be visible in Learning App tokens and could collide with its claims. Instead, memberships and platform-admin grants live in CMS Firestore and are evaluated on every request by the API.
- The CMS Firestore must be isolated from the Learning App's data: either a named database whose rules deny all client access, or a separate project. Learning App service accounts get **no IAM role** on the CMS database.
- **Dependency:** the existing Learnapy PWA Firebase configuration was not available during Phase 1. Local development uses the Auth emulator. See `IMPLEMENTATION-LOG.md`.

## 9. Scalability

- Stateless Cloud Run services scale independently (API on request concurrency; worker on Cloud Tasks dispatch rate).
- Firestore scales horizontally; all queries are scoped by `workspaceId` and use declared composite indexes (`infrastructure/firebase/firestore.indexes.json`).
- Membership lookup is 1–2 indexed queries per request; a short-lived in-process cache can be added if needed (revocation latency trade-off documented in `SECURITY-MODEL.md`).
- Heavy work (AI, media, publishing) moves to the worker via Cloud Tasks with retries and idempotent task IDs.

## 10. Design system

The admin UI uses the Learnapy 2.0 brand from the learning app: Lexend (self-hosted), a warm cream canvas, brand green `#58CC02`,
pressable 3D controls, 14px and 22px radii, a sky focus ring, the dog mascot and lucide icons. The UI is light only.
- Tokens live in `packages/ui/src/styles/tokens.css`. The brand `--lnp-*` palette is mapped to shadcn/ui semantic variables and exposed to Tailwind v4 through `@theme`.
- Components use those tokens only.

The full reference is in [`DESIGN-SYSTEM.md`](DESIGN-SYSTEM.md). It covers the token table, components, mascot usage and the contrast-driven deviations from the brand.

## 11. Deployment (not performed in Phases 1–2)

- admin-web → Firebase Hosting, with rewrite `/api/**` → Cloud Run `content-api` (same origin, no CORS needed in prod).
- content-api, content-worker → Cloud Run from Dockerfiles in each service (built from the monorepo root).
- CI (GitHub Actions) runs lint, typecheck, unit, emulator integration tests, build and e2e. **No deploy jobs exist**; adding them requires explicit approval and workload identity federation (no long-lived keys).
