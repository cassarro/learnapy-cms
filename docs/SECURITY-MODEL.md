# Learnapy Content Studio — Security Model

Status: Phase 2 (curriculum intelligence added). Source of truth for later phases.

## 1. Principles
- **Deny by default** at every layer (Firestore rules, Storage rules, API routes, UI).
- **Server-side enforcement.** The API authorises every request from the verified token + CMS Firestore memberships. The UI hides/disables controls purely for usability.
- **Least privilege** via fine-grained permissions; roles are bundles of permissions.
- **No secrets in the browser.** Only the public Firebase web config is shipped. Service credentials come from the Cloud Run service account (ADC) or Secret Manager.
- **No learner personal data** is stored (see `PRODUCT-STRATEGY.md`).

## 2. Threat model (summary)
| Threat | Mitigation |
| --- | --- |
| Forged/expired token | `verifyIdToken(token, checkRevoked=true)` against the configured project; 401 otherwise. |
| Stolen session after revocation/disable | Revocation check on each request; disabled users fail verification. |
| Unverified email sign-ups gaining access | Access requires an explicit membership grant; additionally `REQUIRE_EMAIL_VERIFIED=true` (default) rejects unverified emails with `403 EMAIL_NOT_VERIFIED`. |
| Horizontal privilege escalation (other workspace) | Every workspace route resolves memberships for *that* workspace (or its organisation); 404 is not used to hide—403 `FORBIDDEN` is returned consistently and audited. |
| Vertical escalation (self-granting roles) | `members.manage` required; callers cannot modify or delete their own membership; `platform_admin` cannot be granted via the API. |
| Direct DB access from the browser | Firestore and Storage rules deny all client reads/writes. Browser has no Firestore SDK. |
| Injection / malformed input | Zod validation of params, query and body; body size limit 100 kB; unknown keys rejected (`strict`). |
| Information leakage in errors | Structured error envelope; stack traces never returned; 5xx return generic message + correlation ID. |
| Account enumeration on password reset | UI always shows the same confirmation message. |
| Clickjacking/XSS | Hosting security headers (CSP, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, HSTS, `nosniff`, Referrer-Policy); React escaping; `helmet` on the API. |
| Production pointed at emulators / test project | Env validation refuses emulator hosts when `APP_ENV` is `staging`/`prod`; local project ID must start with `demo-`. |
| Leaked deploy credentials | No deploy jobs; future deploys must use Workload Identity Federation, never JSON keys in GitHub. |
| Server-side request forgery through curriculum sources (Phase 2) | `safeFetch`: HTTPS only, exact-host allowlist per source re-checked on every redirect (max 5), DNS resolution that refuses private, loopback, link-local and metadata addresses at connect time, response size and time limits, per-source rate limit. Private hosts can only be enabled with `CURRICULUM_FETCH_ALLOW_PRIVATE_HOSTS`, which env validation rejects outside local/test. |
| Scraping a site whose terms forbid it | Each source carries an `access` record. Sync is refused (`409 SOURCE_ACCESS_NOT_PERMITTED`, recorded as a blocked run) unless automated access is `permitted`, and only `platform.manage` may change that record. curriculum.gov.mt is `not_permitted`. |
| Malicious or oversized uploads | Upload route only for `canonical.sources.manage`; raw body limited to `CURRICULUM_MAX_DOCUMENT_BYTES` (15 MB) on that one route; the format is detected from content type, URL and magic bytes, and anything other than PDF, HTML or text is recorded as unsupported and never parsed; unit-filter patterns must compile; the declared official URL must be on the source's allowed domains; files are stored by SHA-256 in a client-denied bucket path (`curriculum-snapshots/`). |
| Prompt injection or invented objectives from an AI provider | Document text is treated as data. Every interpreter output is schema-validated and grounded against the source text (word 4-grams); ungrounded items are dropped and a run with more than 20% ungrounded items fails. Nothing material becomes current without a reviewer. |
| Unreviewed curriculum reaching organisations or learners | Candidate, rejected and rolled-back data is visible only with `canonical.read`. Workspace readers and the Delivery API see approved revisions only. |
| Delivery API abuse | Separate router with its own credentials: Google OIDC ID tokens for an allow-listed service account and audience. The static `DELIVERY_DEV_TOKEN` is accepted only in local/test (env validation refuses it elsewhere) and compared in constant time. |

## 3. Authentication
- Firebase Auth (email/password in Phase 1; SSO providers can be added when the shared Learnapy configuration is known).
- Client persistence: `browserSessionPersistence` — sessions end when the browser session ends; ID tokens (1 h) are refreshed by the SDK and sent as `Authorization: Bearer`.
- Sign-out clears the Firebase session and all cached query data.
- Password recovery: Firebase `sendPasswordResetEmail`; neutral confirmation message.
- The API needs no secret to verify tokens; it uses Google public keys for the configured `FIREBASE_PROJECT_ID`.

## 4. Authorisation

### 4.1 Permissions
| Permission | Meaning | Phase used |
| --- | --- | --- |
| `platform.manage` | Manage organisations/workspaces globally | 1 |
| `workspace.read` | View workspace | 1 |
| `workspace.manage` | Edit workspace settings | 2 |
| `members.read` / `members.manage` | View / change workspace members and roles | 1 |
| `audit.read` | View workspace audit log | 1 |
| `curriculum.read` / `curriculum.manage` | Frameworks, subjects, levels | 2 |
| `objectives.read` / `objectives.manage` | Learning objectives | 2 |
| `content.read` / `content.create` / `content.edit` / `content.submit` | Content authoring | 3 |
| `templates.read` / `templates.manage` | Activity templates | 3 |
| `media.read` / `media.upload` | Media library | 3 |
| `review.read` / `review.decide` | Review queue | 4 |
| `publishing.read` / `publishing.publish` | Releases | 5 |
| `ai.generate` | AI generation jobs | 6 |
| `analytics.read` | Aggregate analytics | 7 |

### 4.2 Role → permission matrix (workspace roles)
| Permission | Platform Admin | Organisation Admin | Curriculum Manager | Content Creator | Educator | Content Reviewer | Publisher | Read-only |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| platform.manage | ✔ | | | | | | | |
| workspace.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| workspace.manage | ✔ | ✔ | ✔ | | | | | |
| members.read / members.manage | ✔ | ✔ | ✔ | | | | | |
| audit.read | ✔ | ✔ | ✔ | | | | ✔ | |
| curriculum.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| curriculum.manage | ✔ | ✔ | ✔ | | | | | |
| objectives.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| objectives.manage | ✔ | ✔ | ✔ | | | | | |
| content.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| content.create / edit / submit | ✔ | | | ✔ | ✔ | | | |
| templates.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| templates.manage | ✔ | | ✔ | | | | | |
| media.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| media.upload | ✔ | | | ✔ | ✔ | | | |
| review.read | ✔ | ✔ | ✔ | | | ✔ | ✔ | |
| review.decide | ✔ | | | | | ✔ | | |
| publishing.read | ✔ | ✔ | ✔ | | | | ✔ | |
| publishing.publish | ✔ | | | | | | ✔ | |
| ai.generate | ✔ | | | ✔ | | | | |
| analytics.read | ✔ | ✔ | ✔ | | | | ✔ | |

Phase 2 added **Organisation Admin** (`organisation_admin`: members, settings, audit, curriculum selection and supplementary
objectives, but no authoring, review or publishing) and **Read-only** (`viewer`). In Phase 2, `curriculum.read` and
`objectives.read` cover the approved canonical curriculum and this workspace's coverage; `curriculum.manage` selects which
canonical curricula the workspace uses; `objectives.manage` creates organisation (supplementary) objectives;
`content.create` / `content.edit` manage learning packages and their alignments and resolve alignment reviews.

### 4.2a Platform curriculum roles (Phase 2)
Canonical curricula are platform data, outside any organisation. They are changed only by holders of platform roles
stored in `platformRoles/{uid}` (granted by seed or an operator, never through the API or a workspace membership).

| Platform permission | Platform Admin | Curriculum Admin | Curriculum Reviewer |
| --- | :-: | :-: | :-: |
| `platform.manage` (organisations, workspaces, source access records) | ✔ | | |
| `canonical.read` (all canonical data, including candidates, sources, runs, jobs) | ✔ | ✔ | ✔ |
| `canonical.sources.manage` (configure, pause, sync, upload, retry jobs) | ✔ | ✔ | |
| `canonical.review` (approve, reject, roll back change sets; dismiss review tasks) | ✔ | ✔ | ✔ |

A curriculum reviewer can approve but cannot upload, so the person who imports a document need not be the one who
approves it. Platform curriculum roles grant nothing inside organisation workspaces.

The matrix is code (`packages/domain/src/permissions.ts`) and covered by unit tests. Users may hold multiple roles; effective permissions are the union.

### 4.3 Scope evaluation
For a request on workspace `W` in organisation `O`, effective permissions =
`platformAdmin ? ALL : ∪ roles of active memberships where (scopeType=workspace ∧ scopeId=W) ∨ (scopeType=organisation ∧ scopeId=O)`.
Archived workspaces and suspended organisations deny everything except to platform admins.

### 4.4 Separation of duties (Phase 4+)
A user cannot `review.decide` on a content version they authored, nor publish a release consisting solely of their own unreviewed work — enforced server-side.

### 4.5 Revocation latency
Membership changes take effect on the next request (no caching in Phase 1). If a cache is introduced, TTL must be ≤ 60 s and documented.

## 5. Data protection
- Firestore rules: `allow read, write: if false` for all client paths (`infrastructure/firebase/firestore.rules`), tested with `@firebase/rules-unit-testing`.
- Storage rules: deny all client access, including `curriculum-snapshots/` (official document snapshots, Phase 2); the API will issue short-lived signed URLs (Phase 3).
- Admin SDK runs with the Cloud Run service account; least-privilege IAM (`roles/datastore.user` on the CMS DB, `roles/storage.objectAdmin` on CMS buckets only).
- Personal data held: staff email, display name, UID, audit actor info. Retention policy for audit events: TBD with DPO (recommend ≥ 1 year).

## 6. Configuration & secrets
- All config via environment variables validated with Zod at boot (`services/*/src/config.ts`, `apps/admin-web/src/config.ts`).
- `VITE_*` variables are public by definition; the web config schema only accepts the known public Firebase keys and the API base URL.
- Server secrets (future AI provider keys etc.) come from Secret Manager mounted as env vars on Cloud Run; never committed; `.env*` files are git-ignored except `*.example`.

## 7. Audit logging
Written by the API for: membership create/update/delete, organisation/workspace creation, and authorisation denials on workspace routes (`authz.denied`). Phase 2 adds: `curriculum.source.updated`, `curriculum.sync.requested`, `curriculum.sync.refused`, `curriculum.document.uploaded`, `curriculum.changeset.approved` / `rejected` / `rolled_back`, `curriculum.review_task.dismissed`, `curriculum.job.retried`, `workspace.curriculum_links.updated`, `objectives.supplementary.created`, `content.package.created`, `content.package.status_changed`, `content.alignments.updated` and `content.alignment_review.resolved`. Platform-level curriculum actions have no workspace scope. Events include actor, target, outcome, correlation ID. The audit collection is append-only from the application's perspective (no update/delete code paths); in production, export to BigQuery/Cloud Logging sink for tamper-evident retention (Phase 7).

## 8. API error envelope
```json
{ "error": { "code": "FORBIDDEN", "message": "Missing permission members.manage", "correlationId": "…", "details": [] } }
```
Codes: `UNAUTHENTICATED` 401, `EMAIL_NOT_VERIFIED` 403, `NO_ACCESS` 403, `FORBIDDEN` 403, `NOT_FOUND` 404, `VALIDATION_FAILED` 400, `CONFLICT` 409, `TASK_TYPE_NOT_REGISTERED` 404, `PAYLOAD_TOO_LARGE` 413, `SOURCE_ACCESS_NOT_PERMITTED` 409 (automated sync refused by the source's access record), `UNRESOLVED_CHANGES` 409 (a change set still has undecided unresolved items), `INTERNAL` 500, `NOT_READY` 503.

## 9. Secure SDLC
- CI: lint, typecheck, unit tests, emulator authz tests, rules tests, build, e2e on every PR.
- Dependabot/`npm audit` recommended (Phase 7). No paid scanners.
- Any change to roles/permissions requires updating §4.2 and the domain tests.
