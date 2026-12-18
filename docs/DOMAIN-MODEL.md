# Learnapy Content Studio — Domain Model

Status: Phase 1 implemented **Identity & Tenancy** and **Audit**; Phase 2 implemented the **Curriculum** model (§3). Content entities (§4) are specified so later phases share one model; they are not yet implemented.

Canonical code: `packages/domain/src`. Field names below match Firestore documents. All timestamps are ISO-8601 strings in API payloads and Firestore `Timestamp`s at rest.

## 1. Identity & tenancy (implemented)

### Organisation — `organisations/{organisationId}`
| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Firestore ID. |
| `name` | string (2–120) | |
| `slug` | string `^[a-z0-9-]{2,64}$` | Unique (enforced by API). |
| `countryCode` | ISO-3166 alpha-2 \| null | Optional home country. |
| `status` | `active` \| `suspended` | |
| `createdAt`, `updatedAt` | timestamp | |
| `createdBy` | uid | |

### Workspace — `workspaces/{workspaceId}`
| Field | Type | Notes |
| --- | --- | --- |
| `id`, `organisationId` | string | |
| `name` | string (2–120) | |
| `slug` | string | Unique within organisation. |
| `description` | string ≤ 500 | |
| `defaultLocale` | BCP-47 (e.g. `en-MT`) | Content default language. |
| `status` | `active` \| `archived` | |
| `createdAt`, `updatedAt`, `createdBy` | | |

### Membership — `memberships/{scopeType}_{scopeId}_{uid}`
| Field | Type | Notes |
| --- | --- | --- |
| `uid` | string | Firebase Auth UID. |
| `email` | string | Denormalised for display. |
| `displayName` | string \| null | |
| `scopeType` | `organisation` \| `workspace` | Organisation scope applies to all its workspaces. |
| `scopeId` | string | organisationId or workspaceId. |
| `organisationId` | string | Always set (for org-wide queries). |
| `roles` | `WorkspaceRole[]` (≥ 1) | See below. |
| `status` | `active` \| `suspended` | Suspended memberships grant nothing. |
| `createdAt`, `updatedAt`, `createdBy`, `updatedBy` | | |

Deterministic IDs make upserts idempotent and prevent duplicate memberships.

### Platform administrator — `platformAdmins/{uid}`
`uid`, `email`, `grantedAt`, `grantedBy`. Grants `platform_admin` globally. Created only by seed/ops tooling (never by the API in Phase 1).

### Platform curriculum roles — `platformRoles/{uid}` (Phase 2)
`uid`, `email`, `roles[]` (`curriculum_admin` \| `curriculum_reviewer`), `grantedAt`, `grantedBy`. Global, created only by
seed/ops tooling, and never grantable through a workspace membership. See `SECURITY-MODEL.md` §4.2a.

### User profile — `userProfiles/{uid}` (reserved)
Minimal professional profile (display name, locale, last seen). **No learner/child data.** Not written in Phase 1.

### Roles
Workspace roles: `organisation_admin`, `curriculum_manager`, `content_creator`, `educator`, `content_reviewer`, `publisher`, `viewer` (read-only). Global roles: `platform_admin`, `curriculum_admin`, `curriculum_reviewer`. Role → permission matrix: `SECURITY-MODEL.md` §4.

## 2. Audit (implemented)

### AuditEvent — `auditEvents/{eventId}` (append-only)
| Field | Type |
| --- | --- |
| `occurredAt` | timestamp |
| `action` | e.g. `membership.upserted`, `membership.removed`, `organisation.created`, `workspace.created`, `authz.denied` |
| `outcome` | `success` \| `denied` \| `failure` |
| `actor` | `{ uid, email }` |
| `target` | `{ type, id }` |
| `organisationId`, `workspaceId` | string \| null |
| `correlationId` | string |
| `metadata` | small JSON object, no secrets, no tokens |

## 3. Curriculum (implemented in Phase 2)

The full schema, with every field, is in [`CURRICULUM-ENGINE.md`](CURRICULUM-ENGINE.md) §2–3. In short:

- **Canonical curriculum is platform data**, not inside an organisation workspace. Taxonomy collections:
  `curriculumJurisdictions`, `curriculumFrameworks`, `curriculumSubjects`, `curriculumStages`, `curriculumLevels`,
  `curriculumTracks` and `curriculumWorkspaces` (one per jurisdiction × framework × subject × stage). Names are maps by
  locale, so any national framework is modelled as data.
- **Sources and monitoring:** `curriculumSources` (registry entries with adapter, allowed domains, access and licensing
  records), `curriculumSyncRuns`, `curriculumDocuments`, `curriculumDocumentVersions` (one per SHA-256, snapshot in Storage)
  and `curriculumExtractionRuns` (provider, model, schema version, items).
- **Objectives:** `learningObjectives/{lo-…}` have stable IDs that never change. Each wording, code, strand, level or track
  change is an immutable `objectiveRevisions/{objectiveId}--r{n}` with source reference and extraction provenance.
  `curriculumVersions` group a scope's revisions (`candidate → future/current → superseded | rejected | rolled_back`).
  Strands and topics are revision attributes, not a forced tree.
- **Change review:** `curriculumChangeSets` (with a `changes` subcollection, one item per detected change) and
  `curriculumReviewTasks`.
- **Organisation side:** `workspaces.curriculumWorkspaceIds[]` (selected curricula), `supplementaryObjectives` (always
  labelled as organisation objectives, never official), `learningPackages` (lesson, practice, assessment; draft, approved,
  published; bodies arrive in Phase 3), `contentAlignments` (package ↔ objective ID **and** revision ID) and
  `coverageSnapshots`.
- **Operations:** `curriculumJobs` (durable queue), `curriculumEvents` (outbox), `curriculumUsage`.

The Phase 1 sketch (frameworks inside organisation workspaces, a strand tree, `ObjectiveMapping`) was replaced by this
model. Cross-framework objective mapping is not built yet.

## 4. Content (Phases 3–5 — specified, not implemented)

- **ActivityTemplate**: `type` (e.g. `multiple-choice`), `schemaVersion` (semver), JSON Schema/Zod for `body`, renderer hints. Templates are versioned and published like content.
- **ContentItem** `workspaces/{ws}/contentItems/{id}`: `kind (lesson|explanation|activity|assessment-item)`, `title`, `locale`, `objectiveIds[]`, `levelIds[]`, `templateType?`, `currentVersionId`, `status` (see lifecycle), `ownerUid`.
- **ContentVersion** `.../contentItems/{id}/versions/{vid}` (immutable once submitted): `body`, `schemaVersion`, `mediaRefs[]`, `authorUid`, `source (human|ai-assisted)`, `aiProvenance?` (model, prompt hash, reviewer).
- **MediaAsset**: storage path, mime, size, `altText`, `licence`, `attribution`, checksum.
- **Review** `.../reviews/{id}`: `contentVersionId`, `reviewerUid`, `decision (approved|changes_requested|rejected)`, `checklist`, `comments[]`.
- **Release**: `workspaceId`, `frameworkId?`, `contentVersionIds[]`, `manifestPath`, `publishedAt`, `publishedBy`, `status (draft|published|withdrawn)`.

### Content lifecycle
`draft → in_review → (changes_requested → draft) | approved → published → (withdrawn)`.
Rules: reviewer ≠ author of the version; publisher must hold `publishing.publish`; published versions are immutable — edits create a new version.

## 5. Explicitly out of scope
Students, classes, progress, attempts, grades, subscriptions, payments, parent/child personal data. These belong to the Learning App.
