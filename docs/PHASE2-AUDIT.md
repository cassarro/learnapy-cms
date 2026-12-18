# Phase 2 audit: Curriculum Intelligence Engine

Audit carried out at the start of Phase 2, before any Phase 2 code was written. It covers the Phase 1 codebase, the official
Malta source, and what Phase 2 reuses or has to change. The design that follows from it is in
[`CURRICULUM-ENGINE.md`](CURRICULUM-ENGINE.md).

## 1. Phase 1 codebase

| Area | State at the start of Phase 2 | Phase 2 decision |
| --- | --- | --- |
| Monorepo (npm workspaces, TS 6, ESM, `@learnapy/source` export condition) | Works for dev, tests and builds. | Reuse. Add one server-only package, `packages/curriculum-engine`. |
| `packages/domain` (roles, permissions, policy, module catalogue) | Workspace-scoped roles only. Platform scope is a single `platform_admin` flag. Curriculum permissions are workspace permissions. | Extend. Add platform curriculum roles and permissions, two workspace roles (`organisation_admin`, `viewer`) and curriculum entity schemas. |
| `packages/content-contracts` (Zod API contracts, error envelope, task envelope) | Studio API v1 only, additive-change policy. | Extend additively. Add curriculum, delivery and job contracts. |
| `packages/server-core` (env, logging, errors, Firebase Admin) | Firebase Admin covers Auth and Firestore. No Storage. | Extend. Add Storage to `initFirebase` for document snapshots. |
| `services/content-api` (Express 5) | Auth, workspace and platform routes. Repositories behind interfaces. Body limit 100 kB. | Extend. Add curriculum admin, canonical read, org alignment and delivery routes. Allow a larger raw body for document uploads on one route only. |
| `services/content-worker` | Health, readiness and a typed task envelope with an empty handler registry. | Make real. Add a durable job runner, the curriculum pipeline handlers and a scheduler tick. |
| Firestore and Storage rules | Deny all client access, with tests. | Keep. New collections inherit deny-all, and the rules tests cover a new curriculum collection. |
| Seed (`scripts/seed`) | Synthetic orgs, workspaces and users. | Extend. Add synthetic curriculum staff users, the Malta source registry entry, and the committed official excerpt fixtures imported through the real pipeline. |
| Admin web | Curriculum and Learning Objectives are placeholder pages. The shell is driven by `STUDIO_MODULES`. | Replace both placeholders with working modules. Add a platform-level curriculum area for curriculum staff who have no workspace membership. |
| Tests | Vitest unit, emulator integration (authz and rules), Playwright e2e with axe. | Extend all three layers. |
| CI | 3 jobs, no deploys. | Keep. The e2e job also starts the Storage emulator. |

### Constraints carried over from Phase 1

The backend enforces authorisation and the browser never touches Firestore. There are no secrets in bundles, no paid
infrastructure and no deploys. The Studio stores no student data. Shared plumbing lives in packages, not in new services.

## 2. Official source: curriculum.gov.mt

Inspected on 18 December 2026. The live site and its `robots.txt` return **HTTP 403 (Cloudflare "Attention Required")** to
both `curl` and headless Chromium from this environment. No attempt was made to get past the challenge. The site's structure
was inspected through public Internet Archive snapshots (`web.archive.org`, Aug 2025 captures).

### 2.1 Terms of use

The curriculum.gov.mt footer links to the gov.mt Terms of Use. Clause (archived copy):

> Not to use any "page-scrape", "robot", "spider" or other automatic device, program, algorithm or methodology, or any similar
> or equivalent manual process, to access, acquire, copy or monitor any portion of the services or any content provided
> through this website …

**Consequence:** scheduled automated discovery and monitoring of curriculum.gov.mt is **not permitted** unless the Ministry
grants written permission or offers an official feed or API. The engine therefore:

1. supports automated sync generically, for sources whose registry entry records that automated access is permitted;
2. registers the Malta source with `access.automated = "not_permitted"` and the reason, so the engine refuses to fetch it;
3. accepts **manual uploads** of documents that an administrator downloaded by hand. These go through the same snapshot,
   hashing, extraction, change detection and review pipeline.

Getting permission, or an official channel, from the Directorate for Learning and Assessment Programmes is an outstanding
decision (see [`CURRICULUM-ENGINE.md` §13](CURRICULUM-ENGINE.md#13-outstanding-decisions)).

### 2.2 Structure observed

- Index page `/resources/syllabi-and-learning-outcomes/` (English, with a Maltese mirror under `/mt/`). It links four stage
  pages: Kinder 1–2, Years 1–6, Years 7–8, Years 9–11. Three PDFs are linked directly.
- Stage page `/years-7-and-8-learning-outcomes-programmes-and-syllabi-2/` has an in-page tab per subject (`#Maths`,
  `#Maltese`, …). Each tab links documents of several kinds:
  - PDFs under `/wp-content/uploads/YYYY/MM/` (most subjects);
  - XLSX workbooks (Broad Learning Outcomes, reporting sheets);
  - external **subject websites**, for example `malti.skola.edu.mt`, `italian.skola.edu.mt`, `c3.skola.edu.mt`, and a
    WordPress site for D&T;
  - SharePoint folders, Facebook and YouTube links, and Outlook "safelinks" wrappers. These are not curriculum documents.
- **Mathematics, Year 7:** four PDFs, Sept 2025 — CCP, Track 1, Track 2, Track 3. Each one is a separate syllabus for one
  programme or track.
- **Maltese, Year 7:** the stage page sends readers to `malti.skola.edu.mt/sillabi-godda/livell-7-7-sena/`, which links PDFs
  per *Rotta* (track) 1–3, a CCP programme ("Kompetenzi Ewlenin") and a literature/metalanguage programme. The documents are
  written in Maltese.
- **Science, Year 7:** a revised 51-page *Learning and Assessment Programme* (published May 2025), plus a CCP edition.

### 2.3 Document structures (why a single parser is not enough)

| Document | Layout | Codes | Extraction concerns |
| --- | --- | --- | --- |
| Maths Y7 CCP / Track 1–3 (2025) | `Strand N`, then `Learning Area Outcome: …`, then `Subject Focus: …`, then sub-headings, then numbered `n I can …` outcomes. | Outcome numbers are per strand and have gaps (shared master numbering across tracks). | Fractions are typeset as stacked glyphs, so text extraction yields `2\n2 = 1`. Some outcomes continue with a second unnumbered `I can …` sentence. |
| Maltese Y7 Rotta 1 (2018) | Running header, then a skill heading (speaking, listening, reading, writing), then numbered outcomes in Maltese (`Nitkellem …`, `Nifhem …`). | Numbers restart per skill section. The number sometimes sits on its own line. | Maltese diacritics (ċ, ġ, ħ, ż). Long multi-line outcomes. No "Strand" keyword. |
| Science Y7 (2025) | A unit page carries `Unit Code: SCI LOF 7.n`, then a keyword column, then topic headings wrapped over lines, then numbered `n. I can …`. Teacher-facing "UNIT OBJECTIVES" lists (`guide students to …`) are **not** learner outcomes. | Unit code plus per-unit number. | 51 pages of mostly guidance. A key-words column is interleaved. Topic headings wrap. |

The engine therefore uses **configurable layout profiles**, selected per document by the source registry's classification
rules, behind one structured-interpretation interface. It never uses a Malta-specific code path (see
[`CURRICULUM-ENGINE.md` §6](CURRICULUM-ENGINE.md#6-extraction)).

### 2.4 Fixtures and licensing

- The repository commits **short official excerpts** as extracted text, in `packages/curriculum-engine/fixtures/official/`.
  Each excerpt file records its source URL, archive capture, SHA-256 of the original file and retrieval date. Excerpts cover
  a few strands or sections per document. They are used for parser and pipeline tests and for the local seed.
- Variants that simulate future changes (modified, renumbered or removed outcomes, formatting-only edits) are
  **explicitly labelled synthetic**, in `fixtures/synthetic/`, and are never presented as official.
- Full official PDFs are **not committed**. To run the full end-to-end import locally, download them by hand into
  `.local/official-documents/` (git-ignored) and run `npm run curriculum:import-local`. They then go through the manual
  upload path.
- Reuse rights for Government of Malta curriculum text (copyright of the Government of Malta) are unconfirmed. The registry
  records `licensing.reuse = "unconfirmed"`, and the engine stores official wording only for internal alignment. Simplified
  or AI rewording is disabled until reuse is confirmed. This is an outstanding decision.

## 3. Reuse versus new work

| Need | Reused | New |
| --- | --- | --- |
| Authn | Firebase ID token verification, `authenticate` middleware | — |
| Authz | `resolveWorkspaceAccess`, `requireWorkspacePermission`, audit on deny | Platform roles collection (`platformRoles`), `requirePlatformPermission`, platform principal resolution |
| API contracts | Zod pattern, error envelope, `/v1` and `/api/v1` mounting | Curriculum and delivery contracts |
| Background work | Worker service and task envelope | Firestore-backed durable job queue, local poller, `/tasks/run-job` endpoint for Cloud Tasks |
| Storage | Storage emulator in `firebase.json`; deny-all rules | Snapshot store (content-addressed by SHA-256) |
| UI | Shell, tokens, Card, Table, Badge, Alert, EmptyState, Mascot, state components, settings-style tab navigation | Curriculum and Objectives modules, comparison view |

## 4. Dependencies (all free; no paid services)

| Package | License | Purpose |
| --- | --- | --- |
| `unpdf` 3.x | MIT | PDF text extraction (bundled pdf.js), page by page, without native binaries. |
| `node-html-parser` 9.x | MIT | HTML discovery and text extraction. |
| `ipaddr.js` 2.x | MIT | SSRF defence: classify resolved IP addresses. |
| `pdf-lib` 1.x (dev only) | MIT | Builds labelled synthetic PDFs in tests. |
| `google-auth-library` (already present via firebase-admin) | Apache-2.0 | Verifies Google OIDC service-to-service tokens for the Delivery API. |

## 5. Infrastructure and ops risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Official site blocks or forbids automation | No automated monitoring for Malta | Manual upload path; permission request; adapter ready to enable via registry flag. |
| Layout change in official PDFs | Wrong or partial extraction | Extraction confidence and grounding check; implausible removals are flagged as unresolved, never auto-applied; nothing promotes without review. |
| Source outage misread as withdrawal | Objectives wrongly withdrawn | Outages only mark documents `unavailable`. Objectives are withdrawn only by an approved change set. |
| Runaway processing cost | Spend | Hash-based change detection, extraction cache keyed by content hash, per-source and global budgets, recorded token usage, no AI calls on read paths. |
| SSRF or malicious documents | Internal network exposure, parser exploits | Allowlisted domains, HTTPS only, DNS resolution checks against private ranges, re-check on every redirect, size, time and content-type limits, PDF parsed in-process with no script execution. |
| Firestore document size (1 MiB) | Large extraction runs fail to save | Extracted items and changes live in subcollections. |
| Cloud Tasks / Scheduler not provisioned | Production jobs need setup | Local poller and scheduler tick now. Cloud Tasks and Cloud Scheduler are an outstanding decision. |
