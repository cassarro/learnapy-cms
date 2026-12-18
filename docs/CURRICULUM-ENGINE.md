# Curriculum Intelligence Engine (Phase 2)

Design reference for discovering, importing, versioning, monitoring and aligning official curricula. Read
[`PHASE2-AUDIT.md`](PHASE2-AUDIT.md) first for the findings behind these decisions. Implementation status per feature is in
[§14](#14-implementation-status).

## 1. Architecture decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | **Canonical curriculum is platform-level data**, outside organisation workspaces. Organisations read it and attach their own content, mappings and supplementary objectives. | One official curriculum, maintained once, reused by every authorised organisation. Spec §3. |
| D2 | **Platform curriculum roles** (`curriculum_admin`, `curriculum_reviewer`) live in `platformRoles/{uid}`, beside `platformAdmins`. They are never grantable through workspace memberships. | Only platform-level users may modify canonical sources (spec §11). Org roles stay unchanged. |
| D3 | **No new services.** The pipeline runs in `content-worker`; all logic lives in `packages/curriculum-engine`, a server-only package shared by API, worker and seed. | Spec §12 and the Phase 1 rule against microservice sprawl. |
| D4 | **Durable jobs in Firestore** (`curriculumJobs`), with idempotency keys as document IDs, leases, attempts and exponential backoff. Local and dev: an in-process poller in the worker. Production: Cloud Tasks calls `POST /tasks/curriculum.run-job` with the job ID, and the job document stays the source of truth. | Works on emulators with no paid infrastructure. Retry-safe and observable. Cloud Tasks only replaces the dispatch mechanism. |
| D5 | **Event outbox** (`curriculumEvents`) records every domain event in spec §12 with a deterministic ID. In-process subscribers turn events into jobs, for example alignment impact and coverage recompute. | Durable, idempotent and replayable. Can later be relayed to Pub/Sub without changing producers. |
| D6 | **Source adapters are data-configured.** A source registry entry selects an adapter type (`html-index`, `manual-upload`) and declares allowed domains, link rules, classification rules and layout profiles. There is no jurisdiction-specific code. | New countries and frameworks need only a new registry entry (spec §2). |
| D7 | **Extraction = text extraction → structured interpretation → validation → grounding check.** The interpreter is an interface. The default is the local `layout-rules` interpreter (deterministic, no AI). A `mock-llm` provider exists for tests. A real LLM provider is an outstanding decision. | Spec §6. No real AI keys in Phase 2. The grounding check makes "AI must not invent objectives" enforceable for any provider. |
| D8 | **Stable objective IDs plus immutable revisions.** An objective's ID never changes. Each wording, code, strand, level, track or prerequisite change is a new revision. | Spec §7. Lets the PWA keep progress against stable IDs (spec §13). |
| D9 | **Nothing material becomes current without review.** A change set is produced per document version. Formatting-only and unchanged items are reconciled automatically, and everything else waits for approval. Approval may set a future effective date. | Spec §7: the latest upload is not automatically current. |
| D10 | **Coverage is computed per organisation workspace** from explicit content alignments, and cached in `coverageSnapshots`. | Content belongs to organisations. Coverage must count distinct active objectives with meaningful approved mappings (spec §9). |
| D11 | **Delivery API** (`/delivery/v1`) is separate from the Studio API. It serves only approved curriculum and published content, to service accounts verified via Google OIDC. Local and test use a static development token that is refused in staging and prod. | Spec §13, `ARCHITECTURE.md` §7. |

## 2. Universal curriculum model

```
Jurisdiction ─┬─ Framework ─┬─ Subject
              │             ├─ Stage ── Level
              │             └─ Track (programme / pathway, optional)
              │
              └─ CurriculumWorkspace = (jurisdiction, framework, subject, stage)
                      │
                      ├─ CurriculumVersion  per scope (level, track): candidate → future/current → superseded | rejected | rolled_back
                      │
                      └─ LearningObjective (stable ID)
                               ├─ ObjectiveRevision (immutable; official wording, codes, strand/topic, source ref, extraction provenance)
                               └─ supersession links (split / merge / replace)

Organisation workspace ── links ──▶ CurriculumWorkspace(s)
      ├─ SupplementaryObjective (org-specific, clearly distinguished)
      ├─ LearningPackage (lesson | practice | assessment; draft | approved | published)
      └─ ContentAlignment (package ↔ objective ID + revision ID, many-to-many)
```

- A **scope** is `(curriculumWorkspaceId, levelId, trackId | null)`. One official document normally covers one scope, for
  example Maths Year 7 Track 2.
- Strands and topics are **attributes of revisions**, not parent documents. Curricula that differ in structure are not
  forced into a strict tree (spec §3). The explorer builds the tree from current revisions.
- **Languages.** Every revision records `language` (BCP-47) for its official wording. Names of subjects, levels and tracks
  are maps by locale.
- **Academic years and effective dates** belong to curriculum versions (`academicYear`, `effectiveFrom`, `effectiveTo`).

## 3. Firestore schema

All collections are top-level, written only by the Admin SDK, and denied to clients by rules. Timestamps are stored as
Firestore `Timestamp` and returned as ISO strings.

### 3.1 Taxonomy

| Collection | ID | Key fields |
| --- | --- | --- |
| `curriculumJurisdictions` | `mt` | `name`, `countryCode`, `locales[]` |
| `curriculumFrameworks` | `mt-lof` | `jurisdictionId`, `name`, `authority`, `languages[]`, `website` |
| `curriculumSubjects` | `mt-lof--mathematics` | `frameworkId`, `slug`, `names{locale:string}` |
| `curriculumStages` | `mt-lof--years-7-8` | `frameworkId`, `names`, `order` |
| `curriculumLevels` | `mt-lof--year-7` | `frameworkId`, `stageId`, `names`, `order` |
| `curriculumTracks` | `mt-lof--track-1` | `frameworkId`, `code`, `names`, `order`, `description` |
| `curriculumWorkspaces` | `mt-lof--mathematics--years-7-8` | `jurisdictionId`, `frameworkId`, `subjectId`, `stageId`, `levelIds[]`, `trackIds[]`, `language`, `status` |

### 3.2 Source registry and monitoring

**`curriculumSources/{sourceId}`**

| Field | Notes |
| --- | --- |
| `authorityName`, `jurisdictionId`, `frameworkId` | |
| `adapter` | `html-index` \| `manual-upload` |
| `sourceUrl`, `sourceType` | `sourceType`: `html_index` \| `pdf` \| `subject_site` \| `structured_file` \| `api` |
| `allowedDomains[]` | Exact hostnames. Redirects or links to other hosts are ignored. |
| `supportedSubjects[]`, `supportedLevels[]` | Taxonomy IDs |
| `syncStrategy` | `incremental` (ETag/Last-Modified + SHA-256) |
| `syncFrequency` | `daily` \| `weekly` \| `manual` (default `daily`) |
| `lastSuccessfulSyncAt`, `lastAttemptedSyncAt`, `nextScheduledSyncAt` | |
| `status` | `healthy` \| `degraded` \| `failing` \| `paused` \| `blocked` |
| `lastError` | `{ code, message, at }` \| null |
| `access` | `{ automated: "permitted" \| "not_permitted" \| "unknown", reason, evidenceUrl, reviewedAt, reviewedBy }` |
| `licensing` | `{ reuse: "permitted" \| "restricted" \| "unconfirmed", notes, termsUrl }` |
| `enabled` | Paused sources are skipped by the scheduler. |
| `discovery` | Adapter configuration: `maxDepth`, `linkRules[]`, `classificationRules[]`, `documentRules[]` (see §5). |
| `limits` | `{ maxDocumentBytes, requestTimeoutMs, maxDocumentsPerRun, requestsPerMinute }` |

**`curriculumSyncRuns/{runId}`**: `sourceId`, `trigger` (`scheduled` \| `manual` \| `upload`), `requestedBy`,
`status` (`queued` \| `running` \| `succeeded` \| `partial` \| `failed` \| `blocked`), `startedAt`, `finishedAt`,
`stats { pagesFetched, documentsDiscovered, documentsNew, documentsChanged, documentsUnchanged, documentsFailed,
documentsUnavailable, extractionsQueued }`, `errors[] { url, code, message }`, `idempotencyKey`.

**`curriculumDocuments/{documentId}`** (one per canonical URL; for uploads, one per declared official URL or file name):
`sourceId`, `url`, `title`, `discoveredFrom`, `format` (`pdf` \| `html` \| `xlsx` \| `other`), `classification
{ curriculumWorkspaceId, levelId, trackId, academicYear, language, layoutProfile, confidence, unresolved[] }`,
`status` (`active` \| `unavailable` \| `unsupported` \| `ignored`), `httpCache { etag, lastModified }`,
`latestVersionId`, `firstSeenAt`, `lastSeenAt`, `lastCheckedAt`, `consecutiveFailures`, `duplicateOfDocumentId`.

**`curriculumDocumentVersions/{documentId}--{sha256[0:16]}`**: `documentId`, `sourceId`, `sha256`, `sizeBytes`,
`contentType`, `retrievedAt`, `retrievedVia` (`fetch` \| `upload`), `uploadedBy`, `snapshotPath`
(`curriculum-snapshots/{sha256}`), `http { status, etag, lastModified }`, `extractionStatus` (`pending` \| `succeeded` \|
`failed` \| `skipped_duplicate` \| `unsupported`), `extractionRunId`.

### 3.3 Extraction

**`curriculumExtractionRuns/{runId}`**: `documentVersionId`, `sha256`, `provider` (`layout-rules` \| `mock-llm` \| …),
`model`, `schemaVersion` (`curriculum-extraction@1`), `layoutProfile`, `status` (`succeeded` \| `failed`), `failure
{ code, message }`, `startedAt`, `finishedAt`, `stats { pages, items, unresolved, rejectedUngrounded }`, `usage
{ inputTokens, outputTokens, estimatedCostUsd }`, `cacheKey` (`provider:model:schema:sha256`).
Items are in the subcollection `items/{n}` (see `extractedObjectiveSchema` in `packages/domain/src/curriculum.ts`):
`strand { code, title }`, `topic`, `officialCode`, `officialWording`, `competency`, `prerequisites[]`,
`assessmentExpectations`, `sourceRef { page, section }`, `confidence`, `issues[]`.

### 3.4 Objectives and versions

**`learningObjectives/{objectiveId}`** (stable, random ID): `curriculumWorkspaceId`, `jurisdictionId`, `frameworkId`,
`subjectId`, `stageId`, `levelId`, `trackId`, `scopeKey`, `status` (`pending` \| `active` \| `withdrawn` \| `superseded`),
`currentRevisionId`, `pendingRevisionId`, `current` (denormalised summary of the current revision: `officialCode`,
`strand`, `topic`, `officialWording`, `language`, `searchTokens[]`), `supersededBy[]`, `createdAt`, `updatedAt`.

**`objectiveRevisions/{revisionId}`** (immutable after approval): `objectiveId`, `revisionNumber`, `curriculumVersionId`,
`changeSetId`, `changeType`, `status` (`proposed` \| `approved` \| `current` \| `superseded` \| `rejected` \|
`rolled_back`), `officialCode`, `strand`, `topic`, `officialWording`, `simplifiedWording` (null unless licensing permits),
`language`, `levelId`, `trackId`, `prerequisites[]`, `assessmentExpectations`, `sourceRef { documentId,
documentVersionId, url, page, section }`, `extraction { runId, provider, model, schemaVersion, confidence, processedAt }`,
`sourceVerified` (from an official source and hash recorded), `extractionVerified` (confirmed by a human reviewer),
`createdAt`, `approvedAt`, `approvedBy`.

**`curriculumVersions/{versionId}`**: `curriculumWorkspaceId`, `levelId`, `trackId`, `scopeKey`, `label`,
`academicYear`, `documentVersionId`, `extractionRunId`, `changeSetId`, `status` (`candidate` \| `future` \| `current` \|
`superseded` \| `rejected` \| `rolled_back` \| `withdrawn`), `effectiveFrom`, `effectiveTo`, `supersedesVersionId`,
`approvedBy`, `approvedAt`.

### 3.5 Change detection and review

**`curriculumChangeSets/{changeSetId}`**: `scopeKey`, `curriculumWorkspaceId`, `levelId`, `trackId`, `baseVersionId`
(null for an initial import), `candidateVersionId`, `documentVersionId`, `status` (`pending_review` \| `auto_applied` \|
`approved` \| `rejected` \| `rolled_back`), `summary { [changeType]: count }`, `material` (bool), `createdAt`,
`decidedAt`, `decidedBy`, `effectiveFrom`.
Subcollection `changes/{n}`: `type`, `objectiveId`, `before` and `after` snapshots, `similarity`, `explanation`,
`sourceRefs`, `progressPolicy`, `decision` (`pending` \| `accepted` \| `rejected`).

Change types: `new`, `modified`, `removed`, `renumbered`, `moved`, `changed_level`, `changed_track`,
`changed_prerequisite`, `formatting_only`, `unchanged`, `unresolved`.

**`curriculumReviewTasks/{taskId}`**: `kind` (`change_set_review` \| `extraction_failed` \| `classification_unresolved`
\| `alignment_review`), `status` (`open` \| `resolved` \| `dismissed`), `priority`, `refs { changeSetId, documentId,
objectiveId, alignmentId }`, `organisationId` and `workspaceId` (alignment tasks only), `title`, `detail`, `createdAt`,
`resolvedAt`, `resolvedBy`, `idempotencyKey`.

### 3.6 Organisation-side

| Collection | Key fields |
| --- | --- |
| `workspaces/{id}.curriculumWorkspaceIds[]` | Curricula selected by an org workspace (additive field). |
| `supplementaryObjectives/{id}` | `organisationId`, `workspaceId`, `curriculumWorkspaceId`, `levelId`, `trackId`, `code`, `wording`, `relatedObjectiveIds[]`, `status`, audit fields. Always labelled "Organisation objective" in the UI and never served as official. |
| `learningPackages/{id}` | `organisationId`, `workspaceId`, `curriculumWorkspaceId`, `levelId`, `trackId`, `title`, `kind` (`lesson` \| `practice` \| `assessment`), `status` (`draft` \| `approved` \| `published`), `version`, `ownerUid`, audit fields. Authoring bodies arrive in Phase 3. |
| `contentAlignments/{id}` | `organisationId`, `workspaceId`, `contentRef { type, id, version }`, `objectiveId`, `revisionId`, `strength` (`full` \| `partial`), `status` (`aligned` \| `partially_aligned` \| `alignment_pending` \| `review_required` \| `outdated` \| `superseded` \| `not_mapped`), `statusReason`, audit fields. |
| `coverageSnapshots/{workspaceId}__{curriculumWorkspaceId}` | Cached coverage rows per level and track, plus `computedAt`. |

### 3.7 Jobs, events, usage

- **`curriculumJobs/{idempotencyKey}`**: `type`, `payload`, `status` (`queued` \| `running` \| `succeeded` \| `failed`
  \| `dead`), `attempts`, `maxAttempts`, `runAfter`, `leaseUntil`, `lastError`, `createdAt`, `finishedAt`, `result`.
- **`curriculumEvents/{sha256(type+key)}`**: `type`, `occurredAt`, `payload`, `dispatched`, `dispatchedAt`.
- **`curriculumUsage/{yyyy-mm-dd}`**: `extractions`, `inputTokens`, `outputTokens`, `estimatedCostUsd`, `byProvider{}`.
- **`curriculumSettings/global`**: `dailyExtractionBudget`, `maxConcurrentFetches`, `defaultLimits`.

### 3.8 Indexes

Composite indexes are declared in `infrastructure/firebase/firestore.indexes.json`, among them:
- `learningObjectives (curriculumWorkspaceId, levelId, trackId, status)`
- `objectiveRevisions (objectiveId, revisionNumber desc)`
- `curriculumSyncRuns (sourceId, startedAt desc)`
- `curriculumChangeSets (status, createdAt desc)`
- `contentAlignments (workspaceId, objectiveId)` and `contentAlignments (objectiveId, status)`
- `curriculumJobs (status, runAfter)`

## 4. Roles and permissions

Platform permissions (global and never workspace-scoped) are defined in `packages/domain/src/permissions.ts`:

| Platform permission | platform_admin | curriculum_admin | curriculum_reviewer |
| --- | :-: | :-: | :-: |
| `canonical.read` (all canonical data incl. candidates, sources, runs, documents) | ✔ | ✔ | ✔ |
| `canonical.sources.manage` (register/configure/pause/sync/upload) | ✔ | ✔ | |
| `canonical.review` (approve/reject/rollback change sets; resolve extraction tasks) | ✔ | ✔ | ✔ |
| `platform.manage` (organisations and workspaces) | ✔ | | |

Workspace roles, additively: `organisation_admin` is organisation administration (members, workspace settings, audit,
curriculum links, supplementary objectives). `viewer` is the read-only user. *Educational reviewer* maps to the existing
`content_reviewer` role. Workspace permissions used by Phase 2:

| Workspace permission | Grants |
| --- | --- |
| `curriculum.read` | Canonical approved curriculum (catalogue, explorer, versions), coverage for this workspace. |
| `curriculum.manage` | Select curriculum workspaces for the org workspace. |
| `objectives.read` | Objective catalogue and details, plus this org's supplementary objectives. |
| `objectives.manage` | Create and edit supplementary objectives. |
| `content.read` / `content.create` / `content.edit` | View / create / edit learning packages and alignments; resolve alignment reviews. |
| `review.decide` | Mark a learning package approved. |
| `publishing.publish` | Mark a learning package published. |

Non-staff never see candidate, rejected or pending curriculum data. Org data (packages, alignments, supplementary
objectives, coverage) is always filtered by `workspaceId`, and cross-org reads return 403.

## 5. Source adapters

```ts
interface SourceAdapter {
  type: "html-index" | "manual-upload";
  discover(source, ctx): AsyncIterable<DiscoveredDocument>;   // pages and links within allowedDomains
}
```

- **`html-index`** fetches `sourceUrl`, extracts anchors, and follows links matching `linkRules`
  (`{ match: regex on URL, follow: true }`) up to `maxDepth`. Every candidate is checked against `allowedDomains`. A link
  becomes a document when it matches `documentRules` (`{ match, format }`). It is classified by the first
  `classificationRules` entry that matches the URL, anchor text or section anchor; each rule names the
  `curriculumWorkspaceId`, `levelId`, `trackId`, `academicYear`, `language` and `layoutProfile`. Unmatched documents are
  kept with `classification.unresolved = ["subject","level",…]` and raise a `classification_unresolved` review task. They
  are never guessed.
- **`manual-upload`** discovers nothing. Documents arrive through `POST …/sources/:id/uploads` with a declared official URL
  and classification. They are hashed and snapshotted like fetched documents.
- **Adding a jurisdiction** means adding taxonomy documents and a registry entry; no code changes. Layout profiles are
  generic (§6.2). A genuinely new layout needs a new profile, which is the only code-level extension point. A real LLM
  interpreter would remove that need, subject to the grounding check.

The Malta registry entry (`packages/curriculum-engine/registry/mt-curriculum-gov-mt.json`) configures `html-index` against
curriculum.gov.mt and `malti.skola.edu.mt`, with `access.automated = "not_permitted"` (see `PHASE2-AUDIT.md` §2.1).

## 6. Extraction

### 6.1 Pipeline

1. **Text extraction** (`extract/text.ts`): PDF → per-page text via `unpdf`; HTML → main-content text via
   `node-html-parser`; `text/plain` passes through. XLSX and other formats are recorded as `unsupported` with a review task.
   A PDF with no text layer fails with `OCR_REQUIRED`, and no objectives are invented; OCR is an outstanding decision.
2. **Structured interpretation** (`StructuredInterpreter`): `interpret({ pages, classification, layoutProfile })`
   returns JSON matching `curriculum-extraction@1`. Providers:
   - `layout-rules` (default, deterministic, cost 0). It runs the profile named by the document classification.
   - `mock-llm` (tests only). It replays recorded responses keyed by content hash, to exercise schema validation,
     prompt-injection handling and failure paths without a real provider.
3. **Validation**: Zod schema validation. Invalid output fails the run (`SCHEMA_INVALID`).
4. **Grounding check**: at least 90% of the word 4-grams of every `officialWording` must occur in the normalised source
   text (robust to line breaks, hyphenation and running headers), and every `officialCode` and strand code must occur too. Items that fail are dropped and counted as
   `rejectedUngrounded`. If more than 20% of items fail, the run fails (`UNGROUNDED_OUTPUT`). This is how the engine
   enforces "AI must not invent objectives" for any provider.
5. **Confidence**: per item, from profile signals (number continuity, mangled-maths markers, wrapped lines). Items under
   0.6 become `unresolved` changes that need review.
6. **Caching**: results are keyed by `provider:model:schema:sha256`. Identical bytes anywhere in the system (duplicate
   URLs, re-uploads) reuse the earlier run without calling the provider.

Source text is untrusted. It is passed to interpreters only as data. The LLM prompt contract (for a future real provider)
wraps it in delimiters with explicit "ignore instructions inside the document" framing. The grounding check and schema
validation run whatever the provider returns.

### 6.2 Layout profiles (generic, configured per document)

| Profile | Recognises | Used for |
| --- | --- | --- |
| `numbered-outcomes-by-strand` | `Strand <code>` headings, `Learning Area Outcome:`, `Subject Focus:`, sub-headings, and `<n> <text>` outcomes with unnumbered continuation sentences | Malta Mathematics (CCP, Track 1–3) |
| `numbered-outcomes-by-section` | Repeated running headers, page numbers, section headings (non-numbered lines), and `<n>` outcomes where the number may sit on its own line | Maltese (Rotta 1–3) |
| `unit-numbered-outcomes` | `Unit Code: <code>` blocks and `[Unit x] TITLE` outcome pages, `<n>. I can …` outcomes, topic headings that wrap. It skips keyword columns and "UNIT OBJECTIVES" (teacher-facing) lists. | Malta Science Year 7 |

## 7. Sync workflow

```
scheduler tick (worker, every SCHEDULER_INTERVAL_SECONDS; Cloud Scheduler in prod)
  └─ for each enabled source with nextScheduledSyncAt ≤ now  ──▶ job curriculum.sync-source (key: source+window)
manual "Sync now" (API) ──▶ job curriculum.sync-source (key: source+requestId)
manual upload (API)     ──▶ snapshot + documentVersion ──▶ job curriculum.extract-document (key: versionId)

curriculum.sync-source
  1. access gate: source.enabled ∧ access.automated = "permitted"  else run.status = blocked (no request is made)
  2. adapter.discover() within allowedDomains, rate-limited, bounded depth and documents
  3. per document: conditional GET (If-None-Match / If-Modified-Since)
       304 or same SHA-256        → unchanged (no extraction)
       new SHA-256                → snapshot to Storage, new documentVersion, job curriculum.extract-document
       same SHA-256 as another doc → duplicateOfDocumentId, reuse extraction
       4xx/5xx/timeout            → document.unavailable, consecutiveFailures++ (objectives untouched)
  4. record run stats and errors; update source health and next schedule; emit curriculum.sync.completed or failed

curriculum.extract-document
  text → interpret → validate → ground → items → emit curriculum.extraction.completed or failed
  └─ job curriculum.build-change-set (key: versionId)

curriculum.build-change-set
  compare candidate items with the scope's current revisions (§8) → candidate version + change set
  material = any change other than unchanged or formatting_only
  ├─ not material → auto-apply (refresh source refs), change set auto_applied
  └─ material     → status pending_review, review task, emit curriculum.objective.revision_detected

approve (API, canonical.review) → job curriculum.apply-change-set
  revisions current (or approved and future if effectiveFrom > now), old revisions superseded, objectives created,
  withdrawn or retargeted, supersession links written, version current or future, previous version superseded
  emit curriculum.objective.created / revision_approved / superseded
  └─ job content.alignment-impact (§9) and curriculum.recompute-coverage

scheduler tick also runs: curriculum.promote-due-versions (future → current at effectiveFrom)
```

Retry and failure behaviour: jobs retry with exponential backoff (`30s × 2^(attempt−1)`, max 5 attempts by default) and then
become `dead`, with a `extraction_failed` review task where relevant. Every write in a handler is idempotent (deterministic
IDs and transactions), so re-running a job after a crash produces no duplicates. A lease (`leaseUntil`) stops two workers
running the same job at once. An expired lease makes the job claimable again; this is how failed jobs recover.

## 8. Change detection

Run per scope, against the current approved revisions:

1. **Normalise** wording: Unicode NFKC, quotes and dashes unified, whitespace collapsed, hyphenation joined, case folded,
   trailing punctuation removed.
2. **Exact** (same code, same raw wording) → `unchanged`.
3. **Same code, same normalised wording** → `formatting_only` (auto-reconciled).
4. **Same normalised wording, different code** → `renumbered`. Different strand → `moved`.
5. **Same code, similarity ≥ 0.5** (token Jaccard + character bigram Dice) → `modified`. A prerequisite-only difference →
   `changed_prerequisite`.
6. **Unmatched new** → `new`. **Unmatched old** → `removed`.
7. **Cross-scope pass** over change sets built in the same batch: a `removed` item in one scope that matches a `new` item
   in another scope of the same curriculum workspace (similarity ≥ 0.9) → `changed_track` or `changed_level`, keeping the
   objective ID.
8. **Safety rules**:
   - an item matching two candidates equally → `unresolved`;
   - low extraction confidence → `unresolved`;
   - if more than 50% of current objectives would be `removed`, the removals become `unresolved` with the explanation
     "possible extraction failure or wrong document".
9. **Semantic comparison** (planned, not built in Phase 2): an AI-capable `SemanticComparator` would only refine
   `modified` items, flagging `meaningChanged`. It depends on the AI provider decision (§13). Whatever is chosen, AI is
   never called for unchanged documents.

Every change carries an `explanation` string, for example "Code 21 kept; wording changed (similarity 0.71): added
'thousandths'". It also carries `before` and `after` source references (document version, page, section). This feeds the
side-by-side comparison view.

**Progress policy** for each approved change (spec §13): `formatting_only` and `renumbered` → `retain`; `modified` with
similarity ≥ 0.85 → `retain`; other `modified` → `retain_and_flag`; `removed` → `archive`. Reviewers can override the
policy per change when approving. Supersession (split, merge, replace → `migrate` with explicit target objective IDs) is
modelled (`supersededBy[]`, the `migrate` policy) but Phase 2 has no detection or review UI for it.

## 9. Content alignment

- Each alignment stores `objectiveId` **and** `revisionId`.
- When a change set is applied, `content.alignment-impact` finds every alignment whose objective changed:
  - formatting-only or renumbered: revision ID moved forward automatically, status unchanged;
  - modified or prerequisite changed: `review_required`;
  - removed or withdrawn: `outdated`;
  - superseded: `superseded`.
  It then creates one `alignment_review` task per affected package for the owning workspace and emits
  `content.alignment.review_required`. For published packages it also emits `content.regeneration.requested` (event only;
  generation is Phase 6).
- Published content is **never modified**. The last approved package keeps serving until a human resolves the review by
  re-confirming against the new revision (→ `aligned` / `partially_aligned`), unmapping, or updating content later.

## 10. Coverage engine

Per org workspace × curriculum workspace × level × track:

| Metric | Definition |
| --- | --- |
| `activeObjectives` | Objectives with `status = active` and a current revision. |
| `withoutContent` | Active objectives with no alignment in status `aligned` or `partially_aligned`. |
| `withLessons` / `withPractice` / `withAssessments` | Distinct active objectives with ≥ 1 meaningful alignment from a package of that kind. |
| `withApprovedOrPublished` | Distinct active objectives with a meaningful alignment from a package in `approved` or `published`. |
| `affectedByChanges` | Distinct objectives with alignments in `review_required` / `outdated` / `superseded`. |
| `requiringReview` | Open `alignment_review` tasks in scope. |
| `fullyCovered` | Meets the configured minimum (default: ≥ 1 lesson **and** ≥ 1 practice **and** ≥ 1 assessment, all approved or published, with `full` strength). One question never counts as full coverage. |

The minimum is configurable per curriculum workspace (`coverageRequirements`). Snapshots are recomputed by job after
alignment changes and change-set application, and emitted as `curriculum.coverage.updated`.

## 11. APIs

### 11.1 Studio API additions (`/v1`, also `/api/v1`)

Platform curriculum (`requirePlatformPermission`):

| Method and path | Permission |
| --- | --- |
| `GET /v1/curriculum/admin/sources` | `canonical.read` |
| `GET /v1/curriculum/admin/sources/:sourceId` | `canonical.read` |
| `PUT /v1/curriculum/admin/sources/:sourceId` (enable, pause, frequency, limits; changing the `access` record needs `platform.manage`) | `canonical.sources.manage` |
| `POST /v1/curriculum/admin/sources/:sourceId/sync` → 202 `{ job, run }` (refused with `SOURCE_ACCESS_NOT_PERMITTED` when blocked) | `canonical.sources.manage` |
| `POST /v1/curriculum/admin/sources/:sourceId/uploads?url=&title=&curriculumWorkspaceId=&levelId=&trackId=&layoutProfile=&academicYear=` (raw body: PDF, HTML or text, ≤ 15 MB) → 202 | `canonical.sources.manage` |
| `GET /v1/curriculum/admin/sources/:sourceId/documents` | `canonical.read` |
| `GET /v1/curriculum/admin/sources/:sourceId/sync-runs` | `canonical.read` |
| `GET /v1/curriculum/admin/documents/:documentId` (versions and extraction runs) | `canonical.read` |
| `GET /v1/curriculum/admin/change-sets?status=` | `canonical.read` |
| `GET /v1/curriculum/admin/change-sets/:id` (with changes) | `canonical.read` |
| `POST /v1/curriculum/admin/change-sets/:id/approve` `{ effectiveFrom?, decisions?: { [changeIndex]: { decision, progressPolicy? } } }` | `canonical.review` |
| `POST /v1/curriculum/admin/change-sets/:id/reject` `{ reason }` | `canonical.review` |
| `POST /v1/curriculum/admin/change-sets/:id/rollback` `{ reason }` | `canonical.review` |
| `GET /v1/curriculum/admin/review-tasks?status=` | `canonical.read` |
| `POST /v1/curriculum/admin/review-tasks/:id/dismiss` | `canonical.review` |
| `GET /v1/curriculum/admin/health` | `canonical.read` |
| `GET /v1/curriculum/admin/jobs?status=` | `canonical.read` |
| `POST /v1/curriculum/admin/jobs/:id/retry` (dead or failed jobs) | `canonical.sources.manage` |

Sources are registered from registry files (`packages/curriculum-engine/registry/*.json`) by the seed or an operator
script, not through the API: the access and licensing records need evidence that only a platform administrator can attest.

Canonical read. Callers pass `?workspaceId=` (workspace permission) unless they hold `canonical.read`:

| Method and path | Permission |
| --- | --- |
| `GET /v1/curriculum/catalog` | `curriculum.read` |
| `GET /v1/curriculum/workspaces/:cwId` (levels, tracks, strands, versions, counts) | `curriculum.read` |
| `GET /v1/curriculum/workspaces/:cwId/objectives?levelId&trackId&strand&q&status&cursor&limit` | `objectives.read` |
| `GET /v1/curriculum/objectives/:objectiveId` (revisions, source refs; plus this workspace's alignments and review status) | `objectives.read` |
| `GET /v1/curriculum/workspaces/:cwId/versions` | `curriculum.read` |

Organisation workspace (`requireWorkspacePermission`):

| Method and path | Permission |
| --- | --- |
| `GET /v1/workspaces/:ws/curriculum-links`, `PUT …` | `curriculum.read`, `curriculum.manage` |
| `GET /v1/workspaces/:ws/coverage?curriculumWorkspaceId=` | `curriculum.read` |
| `GET /v1/workspaces/:ws/supplementary-objectives`, `POST …` | `objectives.read`, `objectives.manage` |
| `GET /v1/workspaces/:ws/learning-packages`, `POST …` | `content.read`, `content.create` |
| `PATCH /v1/workspaces/:ws/learning-packages/:id/status` `{ status }` | `review.decide` (approved) / `publishing.publish` (published) / `content.edit` (draft) |
| `PUT /v1/workspaces/:ws/learning-packages/:id/alignments` `{ alignments: [{ objectiveId, strength }] }` | `content.edit` |
| `GET /v1/workspaces/:ws/alignment-reviews?status=` | `content.read` |
| `POST /v1/workspaces/:ws/alignment-reviews/:taskId/resolve` `{ resolution: "confirm" \| "partial" \| "unmap" }` | `content.edit` |

Approve, rollback, package status and alignment changes enqueue their jobs and then run the short follow-up jobs
(`curriculum.apply-change-set`, `curriculum.rollback-change-set`, `content.alignment-impact`,
`curriculum.recompute-coverage`) inline on a best-effort basis, so the reviewer sees the result at once. Anything left over
is picked up by the worker. The queue stays the source of truth either way.

`GET /v1/me` gains `platformRoles[]` and `platformPermissions[]` (additive). Users with platform roles but no workspace
membership no longer get `NO_ACCESS`.

### 11.2 Delivery API (`/delivery/v1`, server-to-server)

| Method and path | Returns |
| --- | --- |
| `GET /delivery/v1/curricula` | Active curriculum workspaces with levels and tracks. |
| `GET /delivery/v1/curricula/:cwId/objectives?levelId&trackId&cursor` | Current approved objectives: stable `objectiveId`, `revisionId`, code, strand, wording, language. |
| `GET /delivery/v1/objectives/:objectiveId` | Current revision, every approved revision ID (for historical progress), supersession and migration mappings. |
| `GET /delivery/v1/objective-changes?since=<ISO>` | Approved changes feed with `progressPolicy` per objective. |
| `GET /delivery/v1/objectives/:objectiveId/content` | Published learning packages aligned to the objective. |

Auth: `Authorization: Bearer <Google OIDC token>` with `aud = DELIVERY_AUDIENCE` and an email in
`DELIVERY_ALLOWED_SERVICE_ACCOUNTS`. In `local`/`test`, `DELIVERY_DEV_TOKEN` is accepted; env validation rejects it in
`staging`/`prod`. The Delivery API never touches organisation admin data, and never sees learner identifiers.

## 12. Environment configuration

| Variable | Service | Default | Notes |
| --- | --- | --- | --- |
| `FIREBASE_STORAGE_BUCKET` | api, worker | `<project>.appspot.com` | Snapshot bucket. |
| `FIREBASE_STORAGE_EMULATOR_HOST` | api, worker | — | Required in local/test. |
| `CURRICULUM_JOB_POLL_INTERVAL_MS` | worker | `0` (`2000` in `.env.example`) | `0` disables the in-process poller. Production would use Cloud Tasks calling `POST /tasks/curriculum.run-job`. |
| `SCHEDULER_INTERVAL_SECONDS` | worker | `0` (`60` in `.env.example`) | `0` disables the in-process scheduler tick. Production would use Cloud Scheduler. |
| `CURRICULUM_AI_PROVIDER` | worker | `layout-rules` | The only accepted value. `mock-llm` is injected by tests in code and cannot be selected by configuration. |
| `CURRICULUM_MAX_DOCUMENT_BYTES` | api, worker | `15728640` | |
| `CURRICULUM_FETCH_ALLOW_PRIVATE_HOSTS` | worker | `false` | Test-only (local fixture server). Rejected outside `local`/`test`. |
| `CURRICULUM_DAILY_EXTRACTION_BUDGET` | worker | `200` | Extraction runs per day; beyond it, jobs are deferred. |
| `DELIVERY_AUDIENCE`, `DELIVERY_ALLOWED_SERVICE_ACCOUNTS` | api | — | Delivery API OIDC. |
| `DELIVERY_DEV_TOKEN` | api | — | Local/test only. |

## 13. Outstanding decisions

1. **Permission from the Ministry** for automated access to curriculum.gov.mt (and `malti.skola.edu.mt`), or an official
   feed. Until then, Malta is manual upload only.
2. **Reuse licence** for official curriculum text (excerpts in the repo, simplified rewording, delivery to the PWA).
3. **AI provider** for structured interpretation and semantic comparison (for example Vertex AI Gemini, OpenAI or
   Anthropic). Needs a key, billing and a data-processing agreement. The interface, budgets and usage accounting are in place.
4. **OCR**: Google Document AI (paid, best for tables) versus local `tesseract.js` (free, slower, needs Maltese `mlt`
   traineddata). No scanned documents were found in the Malta Year 7 set.
5. **Cloud Tasks and Cloud Scheduler** provisioning (queues, OIDC service accounts, rate limits) when environments exist.
6. **Entitlements**: whether canonical curricula should be restricted per organisation (today any authorised workspace
   member can read approved canonical data).

## 14. Implementation status

Updated at the end of Phase 2. Test evidence is in `IMPLEMENTATION-LOG.md`. "Built" means implemented and covered by
the tests named; anything else is listed as partial or not built.

| Area | Status | Evidence |
| --- | --- | --- |
| Universal model, taxonomy as data (§2–3) | Built. Malta (`mt-lof`) and a synthetic framework (`demo-fw`) are both pure registry data. | Seed, integration tests |
| Source registry, access and licensing gates (§3.2, §5) | Built. Registration is by registry file; the API edits configuration and access records. | `official source access` integration tests |
| `html-index` adapter, SSRF-safe fetch, ETag and hash monitoring (§5, §7) | Built and tested against a loopback fixture publisher. **Never run against curriculum.gov.mt** (automated access not permitted). | `safe-fetch`, `html-index` unit tests; `repeated sync`, `source outages` integration tests |
| Manual upload (§5) | Built. This is how every Malta document is imported. | Integration tests, seed |
| Text extraction: PDF, HTML, plain text (§6.1) | Built. XLSX and other formats are recorded as unsupported. Scanned PDFs fail with `OCR_REQUIRED` (OCR not built). | `pipeline` unit tests |
| Interpreter abstraction, `layout-rules`, `mock-llm` (§6.1) | Built. No real AI provider. | `pipeline` unit tests, flaky-provider integration test |
| Schema validation and grounding (§6.1) | Built. | `pipeline` unit tests |
| Layout profiles (§6.2) | Built: three profiles covering Mathematics, Maltese and Science. | `profiles` unit tests against official excerpts |
| Change detection (§8 steps 1–8) | Built, deterministic. | `compare` unit tests; `same URL, changed content` integration tests |
| Semantic comparison (§8 step 9) | Not built (depends on the AI provider decision). | — |
| Review, approval with effective dates, rejection, rollback (§7) | Built. Future-dated versions are promoted by the scheduler tick. | Integration tests; e2e `curriculum.spec.ts` |
| Supersession (split, merge, replace) | Modelled only; no detection or UI. | — |
| Jobs: idempotency, leases, backoff, dead jobs, admin retry (§3.7, §7) | Built. | `failed job recovery` integration tests |
| Event outbox, all 15 event types (§3.7) | Built. Events are recorded and dispatched in-process; there is no external relay (Pub/Sub). | Integration tests read outbox side effects |
| Content alignment and impact analysis (§9) | Built for learning packages. Package bodies arrive in Phase 3, so packages are metadata only. | Integration tests |
| Coverage engine (§10) | Built. | `compute` unit tests, integration tests, e2e |
| Studio API (§11.1) | Built. | `curriculum.test.ts`, app unit tests |
| Delivery API (§11.2) | Built for curriculum. OIDC verification is implemented but only the dev token path is exercised locally. | Integration tests |
| Admin UI: Curriculum module (overview, explorer, versions, changes with side-by-side review, sources, sync history, source health) and Objective catalogue (filters, detail, revision comparison, alignments) | Built, platform and workspace views. | e2e `curriculum.spec.ts`, axe checks in `a11y.spec.ts` |
| Usage accounting and daily extraction budget (§12) | Built. Cost is always 0 with `layout-rules`. | Health endpoint, unit tests |
| Cloud Tasks and Cloud Scheduler dispatch | Endpoint built (`POST /tasks/curriculum.run-job`); queues and schedules not provisioned. | Worker unit tests |

### 14.1 Malta validation data

All official text comes from official Malta PDFs, retrieved manually from Internet Archive copies (the live site
blocks automated access; see `PHASE2-AUDIT.md`). Nothing is invented.

- **Committed fixtures** (`packages/curriculum-engine/fixtures/official/`): short verbatim excerpts of four documents
  (Mathematics Year 7 Tracks 1 and 2, Maltese Rotta 1, Science Year 7 Unit 7.1), with URL, archive source, SHA-256 and pages
  in `provenance.json`. They feed the seed, the unit tests and the e2e suite.
- **Synthetic fixtures** (`fixtures/synthetic/`): a clearly labelled "version 2" of a Track 1 excerpt used to exercise
  change detection, plus the `demo-fw` synthetic framework. They are never presented as official.
- **Full documents (local only):** with the nine official Year 7 PDFs in `.local/official-documents/` (git-ignored, see
  `registry/mt-documents.json` for names and URLs), `npm run seed -- --reset --local-documents` imports them through the real
  pipeline. Results on 18 Dec 2026:

  | Curriculum | Programme | Objectives extracted | Held for review |
  | --- | --- | --- | --- |
  | Mathematics Year 7 | Core Curriculum Programme | 70 | 1 unresolved |
  | Mathematics Year 7 | Track 1 | 77 | 2 unresolved |
  | Mathematics Year 7 | Track 2 | 110 | 5 unresolved |
  | Mathematics Year 7 | Track 3 | 111 | 3 unresolved |
  | Maltese Year 7 | Rotta 1, 2, 3 | 36 each | — |
  | Science Year 7 | Main syllabus / Core Curriculum Programme | 141 / 56 | — |

  The Mathematics unresolved items are outcomes containing stacked fractions, which PDF text extraction flattens (for
  example "1 6" for ⅙), so their confidence is 0.55. The review gate holds those change sets until a reviewer accepts or
  rejects each item. Counts were not reconciled line by line against the PDFs; spot checks were made while building the
  profiles. Year 8 documents were not imported.

`npm run curriculum:import-local` uploads the local PDFs into an already running stack, which is how a new official
version would be reviewed.

### 14.2 §15 validation scenarios

| Scenario | Test |
| --- | --- |
| Initial import | `initial import › discovers, snapshots, extracts and proposes…`, e2e staff review |
| Repeated sync, no changes | `repeated sync` (ETag and hash fallback) |
| Same URL, changed content | `same URL, changed content › detects new, modified, renumbered, removed and unresolved…` |
| Duplicate documents | `initial import › never extracts a byte-identical duplicate…` |
| New, modified, renumbered objectives | `same URL, changed content`, `compare` unit tests |
| Formatting-only | `formatting-only change › is applied automatically…` |
| Removed or unavailable source | `source outages` (404 document, unreachable index), removal in `same URL, changed content` |
| Failed OCR or AI extraction | `pipeline` unit tests (`OCR_REQUIRED`, schema-invalid, ungrounded, provider failure); `initial import › records a failed extraction…`; `failed job recovery` |
| Unresolved subject or track | `initial import › opens a classification review task…`; unresolved items blocking approval |
| Revision approval | `lets the reviewer approve…`, `applies the approved changes…`, e2e |
| Affected content identification | `applies the approved changes… flags affected content` (alignment statuses, review tasks, coverage) |
| Preservation of historical learner references | `keeps historical revision IDs resolvable…` (Delivery API) and the delivery change feed |
| Unauthorised admin access | `does not let curriculum readers or workspace roles approve`, `authorisation and isolation`, `only lets platform administrators record…` |
| Cross-organisation isolation | `keeps organisation content, alignments and reviews inside their organisation` |
| Rollback | `rolls back to the previous version…` |
| Failed job recovery | `retries a provider failure…`, `reclaims a job whose worker crashed…`, `stops permanent failures… lets an admin retry` |

### 14.3 Running the curriculum tests

- Unit: `npm test` (engine tests are in `packages/curriculum-engine`).
- Integration: `npm run test:integration` starts its own emulators, so stop `npm run dev` first. To run it beside a
  running dev stack, use a copy of `firebase.json` with different emulator ports and pass it with
  `firebase emulators:exec --config <file>`; the tests read the emulator hosts from the environment.
- e2e: `npm run test:e2e`. Its global setup resets and reseeds the emulators it runs against.
