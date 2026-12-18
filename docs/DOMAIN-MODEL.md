# Learnapy Content Studio — Domain Model

Status: Phase 1 implements **Identity & Tenancy** and **Audit**. Curriculum and content entities are specified here so later phases share one model; they are not yet implemented.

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

### User profile — `userProfiles/{uid}` (reserved)
Minimal professional profile (display name, locale, last seen). **No learner/child data.** Not written in Phase 1.

### Roles
`platform_admin` (global only), `curriculum_manager`, `content_creator`, `educator`, `content_reviewer`, `publisher`. Role → permission matrix: `SECURITY-MODEL.md` §4.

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

## 3. Curriculum (Phase 2 — specified, not implemented)

Designed so any national framework can be modelled as data.

- **CurriculumFramework** `workspaces/{ws}/frameworks/{id}`: `countryCode`, `name`, `issuingBody`, `version`, `effectiveFrom/To`, `status (draft|active|retired)`, `levelScheme` (ordered labels, e.g. "Year 1..6", "Key Stage 1..4", "Grade K..12").
- **Subject** `.../subjects/{id}`: `frameworkId`, `name`, `code`.
- **Stage/Level** `.../levels/{id}`: `frameworkId`, `label`, `ordinal`, `ageRange?`.
- **Strand/Topic** tree nodes: `parentId`, `ordinal`, `kind` (configurable per framework).
- **LearningObjective** `.../objectives/{id}`: `frameworkId`, `subjectId`, `levelId`, `strandId?`, `code`, `statement`, `locale`, `bloomLevel?`, `status`, `version`.
- **ObjectiveMapping**: cross-framework equivalence (`sourceObjectiveId`, `targetObjectiveId`, `relation: equivalent|broader|narrower|related`).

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
