# Implementation log

Chronological record of what was built, the decisions taken, verification results and what is still outstanding. Newest entry first.

---

## Phase 2 — Curriculum Intelligence Engine (18 Dec 2026)

Branch: `cursor/phase2-curriculum-intelligence-11ed`, stacked on the Phase 1 branch. The design is in
[`CURRICULUM-ENGINE.md`](CURRICULUM-ENGINE.md) (§14 has the feature-by-feature status and the §15 scenario-to-test map), and
the audit is in [`PHASE2-AUDIT.md`](PHASE2-AUDIT.md).

### Delivered

- **`packages/curriculum-engine`** (server-only, shared by API, worker and seed):
  - universal curriculum model as data, and a source registry with access and licensing gates;
  - the `html-index` and `manual-upload` adapters, and an SSRF-safe fetch with ETag and hash monitoring;
  - PDF, HTML and text extraction, and three layout profiles behind a `StructuredInterpreter` abstraction (`layout-rules`; `mock-llm` for tests);
  - Zod validation and a grounding check, so no invented objectives get through;
  - stable objective IDs with immutable revisions, and deterministic change detection;
  - change sets with review, approval with effective dates, rejection and rollback;
  - alignment impact analysis and a coverage engine;
  - a durable Firestore job queue (leases, backoff, dead jobs), an event outbox with the 15 event types, usage accounting and a daily extraction budget.
- **Roles:**
  - platform `curriculum_admin` and `curriculum_reviewer` (in `platformRoles`);
  - workspace `organisation_admin` and `viewer` (read-only).
- **content-api:**
  - curriculum admin, canonical read and organisation alignment and coverage routes;
  - the server-to-server Delivery API (`/delivery/v1`) with OIDC verification and a local-only dev token;
  - `/v1/me` now returns platform roles.
- **content-worker:** an in-process job poller and scheduler tick, and the Cloud Tasks-compatible `curriculum.run-job` task.
  The task envelope's `workspaceId` is now nullable (additive) for platform-level tasks.
- **admin-web:**
  - **Curriculum** module: overview, explorer, versions, changes with side-by-side review and per-item decisions, sources with upload, sync history and source health;
  - **Objective catalogue**: filters, objective detail, revision comparison, this workspace's alignments;
  - platform routes for curriculum staff with no workspace, and a workspace coverage view.

  The curriculum pages are lazy-loaded.
- **Seed:**
  - Malta taxonomy and the registry entry. Automated access is marked `not_permitted`, so Malta is manual upload only.
  - Official verbatim excerpts imported through the real pipeline.
  - A synthetic framework with a pending change review.
  - Synthetic learning packages.
  - Curriculum staff users: `curriculum@learnapy.test` (Curriculum Admin), `curriculum-reviewer@learnapy.test`, `orgadmin@learnapy.test` and `viewer@learnapy.test`.
  - `--local-documents` imports the full official PDFs from the git-ignored `.local/official-documents/`.
- **Infrastructure:**
  - composite indexes for the new queries;
  - rules tests covering the curriculum collections and `curriculum-snapshots/`;
  - both Dockerfiles build and ship the engine package.

### Verification results

Run on 18 Dec 2026, between about 10:25 and 10:35 CET (Node 24.24.0):

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | Pass |
| Typecheck | `npm run typecheck` | Pass |
| Unit tests | `npm test` | 121 passed: domain 27, contracts 6, server-core 11, curriculum-engine 39, ui 4, content-api 13, content-worker 5, admin-web 16 |
| Integration (emulators) | `npm run test:integration` (run against a second emulator set on other ports, beside the dev stack) | 129 passed in 3 files, including 38 curriculum scenario tests |
| Build | `npm run build` | Pass. Main chunk 791 kB (239 kB gzip; Vite still warns above 500 kB); curriculum chunks 48 kB, 21 kB and 8 kB |
| End-to-end (Playwright + axe) | `playwright test` against the running dev stack | 16 passed, including axe checks on every curriculum tab, the change review, the upload dialog, the catalogue, objective detail, coverage and the selection dialog |

Manual checks on the local stack with the nine official Year 7 PDFs imported (`seed --reset --local-documents`):

- **Mathematics:** 368 objectives (Core Curriculum Programme 70, Tracks 1–3: 77, 110, 111), with 11 low-confidence items held for review.
- **Maltese:** 108 objectives (36 per Rotta).
- **Science:** 197 objectives (141, plus 56 in the Core Curriculum Programme).
- **Malta sync:** "Sync now" on the Malta source returns `409 SOURCE_ACCESS_NOT_PERMITTED` and records a blocked run.

Screenshots and walkthrough videos were captured from this state.

Not verified locally: container images (no Docker in the VM; the CI job builds them), OIDC verification against real
Google tokens, and Cloud Tasks or Cloud Scheduler (not provisioned).

### Decisions

- Canonical curricula are platform data, maintained once by platform curriculum staff and read by organisations.
- curriculum.gov.mt forbids automated access in its terms, and its live site returns a Cloudflare 403 from this
  environment. **No automated retrieval was attempted.** The documents were read from Internet Archive copies, and Malta is
  handled by manual upload.
- No real AI provider is used. The deterministic `layout-rules` interpreter sits behind the provider interface, and
  grounding plus review make any future provider safe to plug in.
- The job queue lives in Firestore. Cloud Tasks would only be a dispatcher, so everything runs on the emulators at no cost.
- Material changes never auto-apply. Only `unchanged` and `formatting_only` changes are reconciled automatically, and those
  revisions are flagged as not human-verified.

### Known limitations

- **Stacked fractions:** PDF text extraction flattens them in the Mathematics syllabi (for example "1 6"). Those 11 items
  are held as unresolved, and a reviewer must accept or reject each one. Scanned PDFs fail with `OCR_REQUIRED`, because no
  OCR is built.
- **Not built:** semantic comparison, supersession detection (split or merge) and cross-framework mapping.
- **Partial or untested features:**
  - Learning packages are metadata only (bodies arrive in Phase 3).
  - Delivery OIDC is untested against real tokens.
  - Year 8 documents and the XLSX Broad Learning Outcomes are not imported.
- **Unverified counts:** extracted counts were not reconciled line by line against the PDFs.
- **Delivery feed paging:** the delivery change feed pages 50 change sets at a time by `appliedAt`.
- **Bundle size:** the main bundle is still a single 791 kB chunk (Phase 1 dependencies).

### Outstanding decisions

See `CURRICULUM-ENGINE.md` §13:
- Ministry permission for automated access, or an official feed;
- the reuse licence for official text;
- the AI provider;
- OCR;
- Cloud Tasks and Scheduler provisioning;
- per-organisation entitlements to canonical curricula.

---

## Phase 1 follow-up: Learnapy brand restyle (18 Dec 2026)

This replaces the temporary teal and indigo design tokens with the real Learnapy 2.0 brand from the learning app (`learnapy-ai`). The
reference is [`DESIGN-SYSTEM.md`](DESIGN-SYSTEM.md).

- **Tokens** (`packages/ui/src/styles/tokens.css`): the brand `--lnp-*` palette is copied from learnapy-ai, mapped to the shadcn/ui semantic variables, and exposed to Tailwind v4. Brand radii (10/14/18/22/24px), solid 3D shadows, `ease-lnp` motion, and reduced-motion support. Light only.
- **Font:** Lexend variable, self-hosted through `@fontsource-variable/lexend` (OFL), because the Hosting CSP allows `font-src 'self'` only.
- **Components:**
  - Pressable 3D buttons (2px border, offset shadow, 3px press).
  - 48px inputs with the sky focus treatment.
  - Brand cards with tone gradients, chips, banners, dialogs, menus, tables and toasts.
- **App shell:** a light sidebar modelled on the app's 2.0 sidenav, plus a translucent sticky header and a redesigned overview with a welcome card. Settings tabs became a segmented control. The auth screens follow the app's login: brand header and a centred card with the mascot.
- **Brand assets:**
  - The dog mascot and the "Learnapy" wordmark form the logo.
  - Favicons and the apple-touch icon were generated from the app's waving dog.
  - Four mascot poses (waving, encouraging, peek, worried), converted to WebP at about 15 KB each, appear on the empty, error, planned, not-found and access states.
  - Icons are lucide-react at stroke 2.2.
- **Accessibility:**
  - Ink text on brand green (white is 2.1:1), `#1A5200` links, a sky-deep focus ring, danger-deep destructive buttons and darker input borders. Each deviation is documented in `DESIGN-SYSTEM.md` §6.
  - Fixed a WCAG 2.5.3 "label in name" issue on the workspace switcher and account menu triggers. Their accessible names now include the visible text.
  - Added `tests/e2e/a11y.spec.ts`, which runs axe-core WCAG 2.x A/AA checks (colour contrast included) on 9 screens and states. A control run with white-on-green text confirms the contrast rule fails as expected.
- **Sidebar:** 280px wide (the brand uses 268px), so long labels fit. Planned modules show a clock chip, and screen readers hear "Planned, available in phase N".
- **Verified** after a clean run on 18 Dec 2026 at about 08:15 CET:
  - lint, typecheck and build pass.
  - Unit tests: 70 passed.
  - Integration: 63 passed.
  - e2e: 11 passed (9 existing and 2 new accessibility tests).
  - Bundle: JS 774.95 kB (234.56 kB gzip, +2 kB), CSS 48.33 kB, Lexend woff2 subsets 35–40 kB (each loads only when needed), mascot images 7–19 kB.

---

## Phase 1 follow-up — admin web dev port (18 Dec 2026)

- The Vite dev server port is configurable with `ADMIN_WEB_PORT` (default 5173, validated) and binds `localhost` instead of `127.0.0.1`. On Node 24, `localhost` resolves to `[::1]` first, so another dev server already on `[::1]:5173` now makes Vite fail with "Port 5173 is already in use". Previously Vite started on `127.0.0.1` while the browser's `localhost` silently reached the other app.
- `npm run dev:api` (and so `npm run dev`) sets the API's `CORS_ORIGINS` to `http://localhost:$ADMIN_WEB_PORT` unless `CORS_ORIGINS` is already exported. Playwright uses the same port for its base URL and for the API it starts.
- Verified:
  - Clash: a dummy server on `[::1]:5173` made `npm run dev:web` exit 1 with "Port 5173 is already in use".
  - `ADMIN_WEB_PORT=abc` is rejected.
  - `ADMIN_WEB_PORT=5180 npm run dev`: the web app serves on `localhost:5180`, and the API allows that origin and refuses `localhost:5173`.
  - lint, typecheck, unit tests (70), build and integration tests (63) pass.
  - e2e passes 9/9 on the default port and 9/9 with `ADMIN_WEB_PORT=5180`.

---

## Phase 1 — Foundation (December 2026)

Branch: `cursor/phase1-content-studio-foundation-11ed`

### Delivered

- **Monorepo** (npm workspaces): `apps/admin-web`, `services/content-api`, `services/content-worker`, `packages/domain`, `packages/content-contracts`, `packages/server-core`, `packages/ui`, `infrastructure`, `docs`, `tests`, `scripts`.
- **Domain** (`packages/domain`): the six roles, a single permission matrix, workspace access resolution (organisation-scoped and workspace-scoped memberships, platform administrators), membership modification policy, and the module catalogue that drives the sidebar.
- **Contracts** (`packages/content-contracts`): strict Zod schemas for every `/v1` request and response, the error envelope and error codes, the worker task envelope.
- **content-api** (Express 5 on Cloud Run): Firebase ID token verification (with revocation check and verified email required), role and permission checks on every route, audit events for membership changes and authorisation denials, correlation IDs, structured Cloud Logging-compatible logs, `/healthz` and `/readyz`, CORS allowlist, helmet, 100 kB body limit.
- **content-worker**: task endpoint with envelope validation and an empty handler registry. Unknown task types are rejected with `TASK_TYPE_NOT_REGISTERED`. No queue is wired yet (Phase 6).
- **admin-web** (React 19, Vite, Tailwind 4, shadcn-style components): sign-in, password reset, no-access, email-not-verified and session-expired screens; app shell with the full sidebar (Overview, Curriculum, Learning Objectives, Content Library, AI Generation, Activity Templates, Media Library, Review Queue, Publishing, Analytics, Settings); workspace switcher; Overview; Settings (General, Members with add/update/remove, Audit log); Platform › Organisations for platform administrators. Modules not yet built are shown as **Planned** with the phase they land in. They show no fake data or controls.
- **Infrastructure**: Firebase emulator configuration, deny-all Firestore and Storage rules (all access goes through the API with the Admin SDK), Firestore indexes, Hosting config with security headers, CSP and an `/api/**` rewrite to Cloud Run, Dockerfiles for both services, environment templates, and a CI workflow. **Nothing has been deployed and no cloud resources have been provisioned.**
- **Seed**: `npm run seed` resets the emulators and loads synthetic organisations, workspaces and one user per role (plus no-access and unverified users). It refuses to run unless emulator hosts are set.
- **Docs**: product strategy, architecture, domain model, security model, roadmap, this log, `AGENTS.md`, `README.md`.

### Verification results

All results come from a clean `npm ci` followed by the npm scripts, run on 18 Dec 2026 at about 00:45 CET (Node 24.24.0, npm 11, Java 25, firebase-tools 16).

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | Pass, 0 problems |
| Typecheck | `npm run typecheck` | Pass (all workspaces, tests, scripts) |
| Unit tests | `npm test` | 70 passed: domain 18, contracts 6, server-core 11, ui 4, content-api 11, content-worker 5, admin-web 15 |
| Auth / authorisation and rules tests (emulators) | `npm run test:integration` | 63 passed: API authn/authz matrix 48, Firestore/Storage rules 15 |
| Build | `npm run build` | Pass. Admin bundle: JS 766.92 kB (232.55 kB gzip), CSS 34.44 kB. Vite warns the chunk exceeds 500 kB |
| End-to-end (Playwright, emulators) | `npm run test:e2e` | 9 passed (also 3 consecutive green runs earlier) |

Manual checks against the running local stack (`npm run dev`):

- Signed in as `admin@learnapy.test`. `GET /v1/me` returned 200 with all three synthetic workspaces, including the other organisation's.
- `noaccess@learnapy.test` got 403 `NO_ACCESS`. The UI shows the no-access screen.
- `unverified@learnapy.test` got 403 `EMAIL_NOT_VERIFIED`.
- `creator@learnapy.test` calling `GET /v1/workspaces/ws-primary-maths/members` got 403 `FORBIDDEN` ("Missing permission members.read"), recorded as an `authz.denied` audit event.
- A request with no token got 401 `UNAUTHENTICATED`.
- A curriculum manager requesting another organisation's workspace got 403.
- The production build config refused emulator hosts (exit 1).
- The built bundle contains no service-account or private-key material.
- Worker `/healthz` returned 200.

Not verified locally: container images (Docker is not available in the development VM). The CI `container-images` job builds both images and smoke-tests them, without pushing.

### Decisions

- **Roles live in the CMS Firestore, not in Firebase custom claims.** Role changes take effect on the next request with no token refresh, and they stay separate from the PWA's auth data. The cost is one membership lookup per request.
- **Firestore and Storage rules deny all client access.** The browser only talks to the API, so authorisation is enforced in one place on the backend. Route hiding in the UI is a convenience only.
- **Platform administrators** are a separate `platformAdmins` collection, not a workspace role. They can be granted only by seed or an operator, never through the API.
- **Members cannot modify their own membership** (no self-escalation or self-lockout).
- **Unknown workspace IDs return 403, not 404, to non-administrators**, so workspace existence is not leaked.
- **TypeScript ~6.0** (typescript-eslint does not support 7 yet). **Node 24.12+** (Firebase JS SDK 13 requires it). **Java 25** (firebase-tools 16 requires it).
- **`@learnapy/source` export condition**: packages resolve to `src` in development, tests and typecheck, and to `dist` in production builds, so no package needs pre-building while you develop.
- **`server-core` package** added beyond the required layout to share env validation, logging, the HTTP middleware and Firebase init between the two services without duplicating code.
- **Same routes under `/v1` and `/api/v1`**, so the Hosting rewrite works without path rewriting.
- **Emulator project `demo-learnapy-cms`**: the `demo-` prefix guarantees the emulators never reach a real project.

### Outstanding dependencies

- **Learnapy PWA Firebase configuration and auth setup are not available.** Phase 1 uses emulator auth only. The open decision (recorded in `docs/ARCHITECTURE.md` and `docs/SECURITY-MODEL.md`) is whether the Studio shares the PWA's Firebase Auth tenant or uses its own project. Either way it must not read PWA student data.
- ~~**Brand assets** (logo, palette, typography) from the PWA were not available.~~ Resolved on 18 Dec 2026 by the brand restyle above.
- **No GCP or Firebase projects exist** for dev, staging or prod. `.firebaserc` and `infrastructure/environments/*.env.example` contain placeholders. Creating projects, Cloud Run services, Artifact Registry, Secret Manager entries and service accounts needs approval, because these are paid resources.
- **Email delivery** for password reset works only in the Auth emulator. The production sender and templates depend on the auth decision above.
- **CI secrets and deployment pipeline**: CI only verifies. It does not deploy.

### Known limitations

- The admin bundle is a single 767 kB chunk. Route-level code splitting is deferred until feature modules exist.
- No API rate limiting yet. Plan: Cloud Armor or an in-process limiter before any public exposure.
- Platform administrators' workspace list (`/v1/me`) is capped at 500 workspaces, and the organisations list at 200, with no pagination yet.
- Anyone with `members.manage` (Curriculum Manager) can grant any workspace role, including Curriculum Manager, to other members. Tighter delegation rules are a Phase 2 candidate.
- Organisation-scoped memberships are seeded and honoured but cannot yet be managed from the UI or API.
- `test:e2e` sets `NODE_OPTIONS` inline, so on Windows it needs WSL or Git Bash.
- The worker has no queue integration and no task handlers (by design until Phase 6).
- Curriculum, content, review, publishing, media, AI and analytics modules are not implemented. They show as Planned in the UI.
