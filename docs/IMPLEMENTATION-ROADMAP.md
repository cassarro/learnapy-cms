# Learnapy Content Studio — Implementation Roadmap

Each phase ends with: green CI (lint, typecheck, unit, emulator integration, build, e2e), updated docs, and an `IMPLEMENTATION-LOG.md` entry with actual results. **A phase starts only after explicit approval.**

## Phase 1 — Foundation (done)
- Monorepo, docs set, AGENTS.md.
- Firebase Auth (emulator) sign-in/out, password recovery, protected routes, session handling.
- Roles & permissions in `packages/domain`; server-side authorisation; organisation/workspace scopes.
- content-api: env validation, Admin SDK, health/readiness, correlation IDs, structured logs/errors, audit foundation, members & platform org/workspace endpoints.
- content-worker skeleton (health, task envelope, empty registry).
- Admin shell: sidebar (planned modules marked), header, workspace selector, account menu, overview, settings (workspace, members, audit log), platform organisations.
- Firestore/Storage deny-by-default rules + tests; emulator seed with synthetic data.
- Authn/authz tests, Playwright e2e, GitHub Actions CI (no deploy).

## Phase 2 — Curriculum Intelligence Engine (implemented; awaiting review)
Replaces the earlier "curriculum modelling (CRUD + CSV import)" plan. Design: `docs/CURRICULUM-ENGINE.md` (status in §14). Audit: `docs/PHASE2-AUDIT.md`. Results: `docs/IMPLEMENTATION-LOG.md`.
- Universal curriculum model (jurisdiction → framework → subject/stage/level/track → curriculum workspace), canonical and platform-level.
- Platform curriculum roles (`curriculum_admin`, `curriculum_reviewer`); org roles `organisation_admin`, `viewer`.
- Source registry, data-configured adapters (`html-index`, `manual-upload`), access and licensing gates.
- Durable Firestore job queue, event outbox and scheduler tick in `content-worker`; Cloud Tasks-compatible task endpoint.
- Extraction (PDF/HTML text, layout-profile interpreter behind an AI provider interface, schema validation, grounding check).
- Stable objective IDs, immutable revisions, curriculum versions, change detection, review, approval with effective dates, rollback.
- Content alignment (learning packages with explicit objective + revision mappings), impact analysis, coverage engine.
- Delivery API `/delivery/v1` for approved curriculum (server-to-server).
- Curriculum and Learning Objectives modules in the admin UI.
- Exit criteria: Malta Mathematics Year 7 (CCP, Tracks 1–3) end-to-end; Maltese and Science validated with different document structures; the §15 scenario list covered by tests.

## Phase 2.x — Curriculum follow-ups (need decisions, see `CURRICULUM-ENGINE.md` §13)
- Automated Malta sync once access is permitted; real AI provider; OCR; Cloud Tasks/Scheduler provisioning; entitlements.
- More Malta subjects and stages, XLSX Broad Learning Outcomes ingestion, cross-framework objective mapping.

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
