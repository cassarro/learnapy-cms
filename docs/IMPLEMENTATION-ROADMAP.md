# Learnapy Content Studio — Implementation Roadmap

Each phase ends with: green CI (lint, typecheck, unit, emulator integration, build, e2e), updated docs, and an `IMPLEMENTATION-LOG.md` entry with actual results. **A phase starts only after explicit approval.**

## Phase 1 — Foundation (this phase)
- Monorepo, docs set, AGENTS.md.
- Firebase Auth (emulator) sign-in/out, password recovery, protected routes, session handling.
- Roles & permissions in `packages/domain`; server-side authorisation; organisation/workspace scopes.
- content-api: env validation, Admin SDK, health/readiness, correlation IDs, structured logs/errors, audit foundation, members & platform org/workspace endpoints.
- content-worker skeleton (health, task envelope, empty registry).
- Admin shell: sidebar (planned modules marked), header, workspace selector, account menu, overview, settings (workspace, members, audit log), platform organisations.
- Firestore/Storage deny-by-default rules + tests; emulator seed with synthetic data.
- Authn/authz tests, Playwright e2e, GitHub Actions CI (no deploy).

## Phase 2 — Curriculum modelling
- Frameworks, subjects, levels/stages, strands, learning objectives (CRUD, versioned, status).
- Import from CSV/JSON with validation preview; cross-framework objective mapping.
- `workspace.manage` settings editing.
- Exit criteria: two real frameworks (e.g. Malta primary maths, England KS2) modelled without code changes.

## Phase 3 — Content authoring
- Content Library (items + immutable versions), Activity Templates (schema-driven), Media Library (Cloud Storage, signed URLs, alt-text/licence required).
- Rich editor with template-driven forms; preview renderer shared with Learning App contract.

## Phase 4 — Review workflow
- Review Queue, checklists (accuracy, alignment, accessibility, age-appropriateness), comments, decisions, separation of duties, notifications (in-app).

## Phase 5 — Publishing & Content Delivery API
- Releases, publish/withdraw, snapshot export by worker to Cloud Storage.
- `/delivery/v1` API, OpenAPI + JSON Schema generation, contract tests, consumer auth (OIDC service-to-service and/or Firebase ID token + App Check).
- Learning App integration guide and sample client.

## Phase 6 — AI generation
- Cloud Tasks queue → content-worker handlers; provider abstraction; prompt templates aligned to objectives; cost/usage limits; provenance recorded; all AI output lands as drafts requiring human review.

## Phase 7 — Analytics & hardening
- Aggregate content analytics (no learner-level data), audit export to BigQuery, rate limiting (Cloud Armor), dependency scanning, load testing, DR/backup runbooks, accessibility audit (WCAG 2.2 AA).

## Cross-cutting backlog
- Provision dev/staging/prod projects (requires approval & billing).
- Deploy pipelines via Workload Identity Federation (requires approval).
- ~~Official Learnapy brand assets.~~ Done: the admin UI uses the Learnapy 2.0 brand (see `docs/DESIGN-SYSTEM.md`).
- Shared Firebase Auth configuration with the Learning App.
