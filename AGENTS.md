# AGENTS.md — Learnapy Content Studio

Guidance for humans and AI agents working in this repository.

## Read first
`docs/PRODUCT-STRATEGY.md`, `docs/ARCHITECTURE.md`, `docs/DOMAIN-MODEL.md`, `docs/SECURITY-MODEL.md`, `docs/CURRICULUM-ENGINE.md`, `docs/IMPLEMENTATION-ROADMAP.md`, `docs/IMPLEMENTATION-LOG.md`. These are the source of truth. If code and docs disagree, fix one of them in the same PR.

## Ground rules
- Work only on the approved phase (see roadmap). Do not start the next phase without explicit approval.
- Never deploy, provision cloud resources, or add paid dependencies without explicit approval.
- Never commit secrets or `.env` files. Only `*.example` env files are tracked.
- The Studio must never store learner/student data.
- No fake data or fake features in the UI. Unbuilt modules are shown as **Planned**.
- Authorisation is enforced in `services/content-api`. Any new endpoint must call `requirePermission(...)` (or document why it is public) and have an authz test in `tests/integration`.
- Roles/permissions change only in `packages/domain/src/permissions.ts`, with matching updates to `docs/SECURITY-MODEL.md` §4.2 and unit tests.
- API request/response shapes are defined in `packages/content-contracts` (Zod). Within `/v1`, only additive changes.
- Firestore/Storage rules stay deny-by-default for clients.
- Never fabricate official curriculum data. Official text comes only from official documents, with provenance (URL, SHA-256, pages); synthetic fixtures are labelled as such. Never commit full official documents (`.local/` is git-ignored).
- Respect each source's `access` record: no automated retrieval from a source marked `not_permitted` (curriculum.gov.mt is). Only platform administrators may change that record.
- Curriculum logic belongs in `packages/curriculum-engine`, not in new services. Every interpreter output must pass schema validation and grounding, and material changes must go through review.
- No real AI provider keys or paid services without explicit approval; use `layout-rules` or the `mock-llm` test double.

## Commands (run from repo root)
| Task | Command |
| --- | --- |
| Install | `npm ci` |
| Dev (emulators + seed + api + worker + web) | `npm run dev` |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| Unit tests | `npm test` |
| Auth/authz, rules and curriculum scenario tests (emulators) | `npm run test:integration` |
| Import full official PDFs from `.local/official-documents/` | `npm run curriculum:import-local` |
| E2E (emulators + Playwright) | `npm run test:e2e` |
| Build | `npm run build` |

Node 24.12+ and Java 25+ (required by firebase-tools 16 for the emulators).

## Conventions
- TypeScript strict everywhere; ESM; Node 24.
- Relative imports in packages/services use `.js` extensions (NodeNext).
- Workspace packages export a `@learnapy/source` condition for dev; production uses `dist/`.
- UI components live in `packages/ui`; app-specific composition in `apps/admin-web/src`.
- Follow `docs/DESIGN-SYSTEM.md` (Learnapy brand). Use tokens and brand families from `packages/ui/src/styles/tokens.css`, never raw hex; keep WCAG 2.2 AA (the e2e axe check enforces contrast); light theme only.
- Log with the request logger (`req.log`), never `console.log`, in services.
- Update `docs/IMPLEMENTATION-LOG.md` at the end of every phase with real test results.
