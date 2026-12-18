import { z } from "zod";
import { idSchema } from "./entities.js";

/**
 * Universal curriculum model (docs/CURRICULUM-ENGINE.md §2–3). Jurisdiction-specific
 * facts live in data (taxonomy documents and the source registry), never in code.
 */

export const localizedNamesSchema = z.record(z.string(), z.string().min(1).max(200));
export type LocalizedNames = z.infer<typeof localizedNamesSchema>;

export function localName(names: LocalizedNames, locale = "en"): string {
  return names[locale] ?? names["en"] ?? Object.values(names)[0] ?? "";
}

export const jurisdictionSchema = z.object({
  id: idSchema,
  name: z.string(),
  countryCode: z.string().nullable(),
  locales: z.array(z.string()),
});
export type Jurisdiction = z.infer<typeof jurisdictionSchema>;

export const frameworkSchema = z.object({
  id: idSchema,
  jurisdictionId: idSchema,
  name: z.string(),
  authority: z.string(),
  languages: z.array(z.string()),
  website: z.string().nullable(),
});
export type Framework = z.infer<typeof frameworkSchema>;

const taxonomyBase = { id: idSchema, frameworkId: idSchema, names: localizedNamesSchema, order: z.number().int() };
export const subjectSchema = z.object({ ...taxonomyBase, slug: z.string() });
export const stageSchema = z.object(taxonomyBase);
export const levelSchema = z.object({ ...taxonomyBase, stageId: idSchema });
export const trackSchema = z.object({ ...taxonomyBase, code: z.string(), description: z.string() });
export type Subject = z.infer<typeof subjectSchema>;
export type Stage = z.infer<typeof stageSchema>;
export type Level = z.infer<typeof levelSchema>;
export type Track = z.infer<typeof trackSchema>;

export const coverageRequirementsSchema = z.object({
  minLessons: z.number().int().min(0).default(1),
  minPractice: z.number().int().min(0).default(1),
  minAssessments: z.number().int().min(0).default(1),
  requireApproved: z.boolean().default(true),
  requireFullStrength: z.boolean().default(true),
});
export type CoverageRequirements = z.infer<typeof coverageRequirementsSchema>;
export const DEFAULT_COVERAGE_REQUIREMENTS: CoverageRequirements = coverageRequirementsSchema.parse({});

export const curriculumWorkspaceSchema = z.object({
  id: idSchema,
  jurisdictionId: idSchema,
  frameworkId: idSchema,
  subjectId: idSchema,
  stageId: idSchema,
  levelIds: z.array(idSchema),
  trackIds: z.array(idSchema),
  language: z.string(),
  status: z.enum(["active", "archived"]),
  coverageRequirements: coverageRequirementsSchema,
});
export type CurriculumWorkspace = z.infer<typeof curriculumWorkspaceSchema>;

/** A scope is what one official document normally covers: one level, optionally one track. */
export const NO_TRACK = "all";
export function scopeKey(curriculumWorkspaceId: string, levelId: string, trackId: string | null): string {
  return `${curriculumWorkspaceId}__${levelId}__${trackId ?? NO_TRACK}`;
}

// ---------------------------------------------------------------------------
// Source registry
// ---------------------------------------------------------------------------

export const SOURCE_ADAPTERS = ["html-index", "manual-upload"] as const;
export const SOURCE_TYPES = ["html_index", "pdf", "subject_site", "structured_file", "api"] as const;
export const SYNC_FREQUENCIES = ["daily", "weekly", "manual"] as const;
export const SOURCE_STATUSES = ["healthy", "degraded", "failing", "paused", "blocked"] as const;
export const LAYOUT_PROFILES = ["numbered-outcomes-by-strand", "numbered-outcomes-by-section", "unit-numbered-outcomes"] as const;
export const DOCUMENT_FORMATS = ["pdf", "html", "text", "xlsx", "other"] as const;

export type SourceAdapterType = (typeof SOURCE_ADAPTERS)[number];
export type SyncFrequency = (typeof SYNC_FREQUENCIES)[number];
export type SourceStatus = (typeof SOURCE_STATUSES)[number];
export type LayoutProfile = (typeof LAYOUT_PROFILES)[number];
export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number];

export const layoutProfileSchema = z.enum(LAYOUT_PROFILES);

const regexString = z
  .string()
  .min(1)
  .max(500)
  .refine((v) => {
    try {
      new RegExp(v, "i");
      return true;
    } catch {
      return false;
    }
  }, "Invalid regular expression");

/** Profile options, e.g. a document that bundles mainstream and CCP units. */
export const layoutOptionsSchema = z
  .object({ includeUnitPattern: regexString.optional(), excludeUnitPattern: regexString.optional() })
  .strict();
export type LayoutOptionsConfig = z.infer<typeof layoutOptionsSchema>;

export const classificationTargetSchema = z.object({
  curriculumWorkspaceId: idSchema,
  levelId: idSchema,
  trackId: idSchema.nullable(),
  academicYear: z.string().max(20).nullable().default(null),
  language: z.string().max(20),
  layoutProfile: layoutProfileSchema,
  layoutOptions: layoutOptionsSchema.default({}),
});
export type ClassificationTarget = z.infer<typeof classificationTargetSchema>;

export const classificationRuleSchema = z.object({
  /** Matched case-insensitively against `${url} ${anchorText} ${section}`. Every pattern must match. */
  allOf: z.array(regexString).min(1).max(8),
  target: classificationTargetSchema,
});
export type ClassificationRule = z.infer<typeof classificationRuleSchema>;

export const discoveryConfigSchema = z.object({
  maxDepth: z.number().int().min(0).max(3).default(1),
  /** Pages to follow (HTML), matched against absolute URLs. */
  followLinks: z.array(regexString).max(20).default([]),
  /** Links treated as documents, matched against absolute URLs. */
  documentLinks: z.array(z.object({ match: regexString, format: z.enum(DOCUMENT_FORMATS) })).max(20).default([]),
  classificationRules: z.array(classificationRuleSchema).max(200).default([]),
});
export type DiscoveryConfig = z.infer<typeof discoveryConfigSchema>;

export const sourceLimitsSchema = z.object({
  maxDocumentBytes: z.number().int().min(1024).max(50 * 1024 * 1024).default(15 * 1024 * 1024),
  requestTimeoutMs: z.number().int().min(1000).max(120_000).default(30_000),
  maxDocumentsPerRun: z.number().int().min(1).max(1000).default(200),
  requestsPerMinute: z.number().int().min(1).max(120).default(20),
});
export type SourceLimits = z.infer<typeof sourceLimitsSchema>;

export const sourceAccessSchema = z.object({
  automated: z.enum(["permitted", "not_permitted", "unknown"]),
  reason: z.string().max(2000),
  evidenceUrl: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  reviewedBy: z.string().nullable(),
});
export type SourceAccess = z.infer<typeof sourceAccessSchema>;

export const sourceLicensingSchema = z.object({
  reuse: z.enum(["permitted", "restricted", "unconfirmed"]),
  notes: z.string().max(2000),
  termsUrl: z.string().nullable(),
});
export type SourceLicensing = z.infer<typeof sourceLicensingSchema>;

export const sourceErrorSchema = z.object({ code: z.string(), message: z.string(), at: z.string() });

export const curriculumSourceSchema = z.object({
  id: idSchema,
  name: z.string(),
  authorityName: z.string(),
  jurisdictionId: idSchema,
  frameworkId: idSchema,
  adapter: z.enum(SOURCE_ADAPTERS),
  sourceUrl: z.string(),
  sourceType: z.enum(SOURCE_TYPES),
  allowedDomains: z.array(z.string()),
  supportedSubjects: z.array(idSchema),
  supportedLevels: z.array(idSchema),
  syncStrategy: z.literal("incremental"),
  syncFrequency: z.enum(SYNC_FREQUENCIES),
  lastSuccessfulSyncAt: z.string().nullable(),
  lastAttemptedSyncAt: z.string().nullable(),
  nextScheduledSyncAt: z.string().nullable(),
  status: z.enum(SOURCE_STATUSES),
  lastError: sourceErrorSchema.nullable(),
  access: sourceAccessSchema,
  licensing: sourceLicensingSchema,
  enabled: z.boolean(),
  discovery: discoveryConfigSchema,
  limits: sourceLimitsSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CurriculumSource = z.infer<typeof curriculumSourceSchema>;

export const SYNC_RUN_STATUSES = ["queued", "running", "succeeded", "partial", "failed", "blocked"] as const;
export type SyncRunStatus = (typeof SYNC_RUN_STATUSES)[number];

export const syncRunStatsSchema = z.object({
  pagesFetched: z.number().int(),
  documentsDiscovered: z.number().int(),
  documentsNew: z.number().int(),
  documentsChanged: z.number().int(),
  documentsUnchanged: z.number().int(),
  documentsFailed: z.number().int(),
  documentsUnavailable: z.number().int(),
  extractionsQueued: z.number().int(),
});
export type SyncRunStats = z.infer<typeof syncRunStatsSchema>;
export const EMPTY_SYNC_STATS: SyncRunStats = {
  pagesFetched: 0,
  documentsDiscovered: 0,
  documentsNew: 0,
  documentsChanged: 0,
  documentsUnchanged: 0,
  documentsFailed: 0,
  documentsUnavailable: 0,
  extractionsQueued: 0,
};

export const syncRunSchema = z.object({
  id: z.string(),
  sourceId: idSchema,
  trigger: z.enum(["scheduled", "manual", "upload"]),
  requestedBy: z.string(),
  status: z.enum(SYNC_RUN_STATUSES),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string(),
  stats: syncRunStatsSchema,
  errors: z.array(z.object({ url: z.string().nullable(), code: z.string(), message: z.string() })),
});
export type SyncRun = z.infer<typeof syncRunSchema>;

export const documentClassificationSchema = z.object({
  curriculumWorkspaceId: idSchema.nullable(),
  levelId: idSchema.nullable(),
  trackId: idSchema.nullable(),
  academicYear: z.string().nullable(),
  language: z.string().nullable(),
  layoutProfile: layoutProfileSchema.nullable(),
  layoutOptions: layoutOptionsSchema.default({}),
  confidence: z.number().min(0).max(1),
  unresolved: z.array(z.string()),
});
export type DocumentClassification = z.infer<typeof documentClassificationSchema>;

export const curriculumDocumentSchema = z.object({
  id: z.string(),
  sourceId: idSchema,
  url: z.string(),
  title: z.string(),
  discoveredFrom: z.string().nullable(),
  format: z.enum(DOCUMENT_FORMATS),
  classification: documentClassificationSchema,
  status: z.enum(["active", "unavailable", "unsupported", "ignored"]),
  httpCache: z.object({ etag: z.string().nullable(), lastModified: z.string().nullable() }),
  latestVersionId: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
  consecutiveFailures: z.number().int(),
  duplicateOfDocumentId: z.string().nullable(),
});
export type CurriculumDocument = z.infer<typeof curriculumDocumentSchema>;

export const EXTRACTION_STATUSES = ["pending", "succeeded", "failed", "skipped_duplicate", "unsupported"] as const;

export const documentVersionSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  sourceId: idSchema,
  sha256: z.string(),
  sizeBytes: z.number().int(),
  contentType: z.string(),
  retrievedAt: z.string(),
  retrievedVia: z.enum(["fetch", "upload"]),
  uploadedBy: z.string().nullable(),
  snapshotPath: z.string(),
  http: z.object({ status: z.number().int().nullable(), etag: z.string().nullable(), lastModified: z.string().nullable() }),
  extractionStatus: z.enum(EXTRACTION_STATUSES),
  extractionRunId: z.string().nullable(),
});
export type DocumentVersion = z.infer<typeof documentVersionSchema>;

// ---------------------------------------------------------------------------
// Extraction (curriculum-extraction@1)
// ---------------------------------------------------------------------------

export const EXTRACTION_SCHEMA_VERSION = "curriculum-extraction@1";

export const strandRefSchema = z.object({
  code: z.string().max(80).nullable(),
  title: z.string().max(600).nullable(),
});
export type StrandRef = z.infer<typeof strandRefSchema>;

export const extractedObjectiveSchema = z
  .object({
    strand: strandRefSchema,
    topic: z.string().max(300).nullable(),
    officialCode: z.string().max(40).nullable(),
    officialWording: z.string().min(3).max(4000),
    competency: z.string().max(1000).nullable().default(null),
    prerequisites: z.array(z.string().max(80)).max(20).default([]),
    assessmentExpectations: z.string().max(2000).nullable().default(null),
    sourceRef: z.object({ page: z.number().int().min(1).nullable(), section: z.string().max(600).nullable() }),
    confidence: z.number().min(0).max(1),
    issues: z.array(z.string().max(300)).max(10).default([]),
  })
  .strict();
export type ExtractedObjective = z.infer<typeof extractedObjectiveSchema>;

export const extractionResultSchema = z
  .object({
    schemaVersion: z.literal(EXTRACTION_SCHEMA_VERSION),
    document: z.object({
      subjectName: z.string().max(200).nullable(),
      levelName: z.string().max(200).nullable(),
      trackName: z.string().max(200).nullable(),
      academicYear: z.string().max(40).nullable(),
      language: z.string().max(20).nullable(),
    }),
    objectives: z.array(extractedObjectiveSchema).max(2000),
    unresolved: z.array(z.object({ text: z.string().max(2000), reason: z.string().max(300), page: z.number().int().nullable() })).max(500),
  })
  .strict();
export type ExtractionResult = z.infer<typeof extractionResultSchema>;

export const extractionRunSchema = z.object({
  id: z.string(),
  documentVersionId: z.string(),
  documentId: z.string(),
  sha256: z.string(),
  provider: z.string(),
  model: z.string(),
  schemaVersion: z.string(),
  layoutProfile: layoutProfileSchema.nullable(),
  status: z.enum(["succeeded", "failed"]),
  failure: z.object({ code: z.string(), message: z.string() }).nullable(),
  startedAt: z.string(),
  finishedAt: z.string(),
  stats: z.object({ pages: z.number().int(), items: z.number().int(), unresolved: z.number().int(), rejectedUngrounded: z.number().int() }),
  usage: z.object({ inputTokens: z.number().int(), outputTokens: z.number().int(), estimatedCostUsd: z.number() }),
  cacheKey: z.string(),
  cachedFromRunId: z.string().nullable(),
});
export type ExtractionRun = z.infer<typeof extractionRunSchema>;

// ---------------------------------------------------------------------------
// Objectives, revisions, versions
// ---------------------------------------------------------------------------

export const OBJECTIVE_STATUSES = ["pending", "active", "withdrawn", "superseded"] as const;
export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

export const REVISION_STATUSES = ["proposed", "approved", "current", "superseded", "rejected", "rolled_back"] as const;
export type RevisionStatus = (typeof REVISION_STATUSES)[number];

export const CHANGE_TYPES = [
  "new",
  "modified",
  "removed",
  "renumbered",
  "moved",
  "changed_level",
  "changed_track",
  "changed_prerequisite",
  "formatting_only",
  "unchanged",
  "unresolved",
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];
export const NON_MATERIAL_CHANGES: readonly ChangeType[] = ["unchanged", "formatting_only"];

export const PROGRESS_POLICIES = ["retain", "retain_and_flag", "migrate", "archive"] as const;
export type ProgressPolicy = (typeof PROGRESS_POLICIES)[number];

export const sourceRefSchema = z.object({
  documentId: z.string().nullable(),
  documentVersionId: z.string().nullable(),
  url: z.string().nullable(),
  page: z.number().int().nullable(),
  section: z.string().nullable(),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

export const objectiveSummarySchema = z.object({
  officialCode: z.string().nullable(),
  strand: strandRefSchema,
  topic: z.string().nullable(),
  officialWording: z.string(),
  language: z.string(),
});
export type ObjectiveSummary = z.infer<typeof objectiveSummarySchema>;

export const learningObjectiveSchema = z.object({
  id: z.string(),
  curriculumWorkspaceId: idSchema,
  jurisdictionId: idSchema,
  frameworkId: idSchema,
  subjectId: idSchema,
  stageId: idSchema,
  levelId: idSchema,
  trackId: idSchema.nullable(),
  scopeKey: z.string(),
  status: z.enum(OBJECTIVE_STATUSES),
  currentRevisionId: z.string().nullable(),
  pendingRevisionId: z.string().nullable(),
  current: objectiveSummarySchema.nullable(),
  supersededBy: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LearningObjective = z.infer<typeof learningObjectiveSchema>;

export const objectiveRevisionSchema = z.object({
  id: z.string(),
  objectiveId: z.string(),
  revisionNumber: z.number().int(),
  curriculumVersionId: z.string(),
  changeSetId: z.string(),
  changeType: z.enum(CHANGE_TYPES),
  status: z.enum(REVISION_STATUSES),
  officialCode: z.string().nullable(),
  strand: strandRefSchema,
  topic: z.string().nullable(),
  officialWording: z.string(),
  simplifiedWording: z.string().nullable(),
  language: z.string(),
  levelId: idSchema,
  trackId: idSchema.nullable(),
  prerequisites: z.array(z.string()),
  assessmentExpectations: z.string().nullable(),
  sourceRef: sourceRefSchema,
  extraction: z.object({
    runId: z.string().nullable(),
    provider: z.string(),
    model: z.string(),
    schemaVersion: z.string(),
    confidence: z.number(),
    processedAt: z.string(),
  }),
  sourceVerified: z.boolean(),
  extractionVerified: z.boolean(),
  createdAt: z.string(),
  approvedAt: z.string().nullable(),
  approvedBy: z.string().nullable(),
});
export type ObjectiveRevision = z.infer<typeof objectiveRevisionSchema>;

export const CURRICULUM_VERSION_STATUSES = ["candidate", "future", "current", "superseded", "rejected", "rolled_back", "withdrawn"] as const;
export type CurriculumVersionStatus = (typeof CURRICULUM_VERSION_STATUSES)[number];

export const curriculumVersionSchema = z.object({
  id: z.string(),
  curriculumWorkspaceId: idSchema,
  levelId: idSchema,
  trackId: idSchema.nullable(),
  scopeKey: z.string(),
  label: z.string(),
  academicYear: z.string().nullable(),
  documentId: z.string().nullable(),
  documentVersionId: z.string().nullable(),
  extractionRunId: z.string().nullable(),
  changeSetId: z.string().nullable(),
  status: z.enum(CURRICULUM_VERSION_STATUSES),
  effectiveFrom: z.string().nullable(),
  effectiveTo: z.string().nullable(),
  supersedesVersionId: z.string().nullable(),
  objectiveCount: z.number().int(),
  createdAt: z.string(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
});
export type CurriculumVersion = z.infer<typeof curriculumVersionSchema>;

// ---------------------------------------------------------------------------
// Change detection and review
// ---------------------------------------------------------------------------

export const changeSnapshotSchema = z.object({
  officialCode: z.string().nullable(),
  strand: strandRefSchema,
  topic: z.string().nullable(),
  officialWording: z.string(),
  levelId: idSchema.nullable(),
  trackId: idSchema.nullable(),
  prerequisites: z.array(z.string()),
  sourceRef: sourceRefSchema,
  revisionId: z.string().nullable(),
  confidence: z.number().nullable(),
});
export type ChangeSnapshot = z.infer<typeof changeSnapshotSchema>;

export const changeSchema = z.object({
  index: z.number().int(),
  type: z.enum(CHANGE_TYPES),
  objectiveId: z.string().nullable(),
  before: changeSnapshotSchema.nullable(),
  after: changeSnapshotSchema.nullable(),
  similarity: z.number().nullable(),
  explanation: z.string(),
  progressPolicy: z.enum(PROGRESS_POLICIES).nullable(),
  decision: z.enum(["pending", "accepted", "rejected"]),
  /** The other half of a cross-scope move (changed_track / changed_level). */
  linkedChange: z.object({ changeSetId: z.string(), index: z.number().int(), scopeKey: z.string() }).nullable().default(null),
});
export type CurriculumChange = z.infer<typeof changeSchema>;

export const CHANGE_SET_STATUSES = ["pending_review", "auto_applied", "approved", "rejected", "rolled_back"] as const;
export type ChangeSetStatus = (typeof CHANGE_SET_STATUSES)[number];

export const changeSetSchema = z.object({
  id: z.string(),
  scopeKey: z.string(),
  curriculumWorkspaceId: idSchema,
  levelId: idSchema,
  trackId: idSchema.nullable(),
  baseVersionId: z.string().nullable(),
  candidateVersionId: z.string(),
  documentId: z.string().nullable(),
  documentVersionId: z.string().nullable(),
  status: z.enum(CHANGE_SET_STATUSES),
  summary: z.record(z.string(), z.number().int()),
  material: z.boolean(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decisionReason: z.string().nullable(),
  effectiveFrom: z.string().nullable(),
  appliedAt: z.string().nullable(),
});
export type ChangeSet = z.infer<typeof changeSetSchema>;

export const REVIEW_TASK_KINDS = ["change_set_review", "extraction_failed", "classification_unresolved", "alignment_review"] as const;
export type ReviewTaskKind = (typeof REVIEW_TASK_KINDS)[number];

export const reviewTaskSchema = z.object({
  id: z.string(),
  kind: z.enum(REVIEW_TASK_KINDS),
  status: z.enum(["open", "resolved", "dismissed"]),
  priority: z.enum(["high", "normal", "low"]),
  title: z.string(),
  detail: z.string(),
  refs: z.object({
    changeSetId: z.string().nullable(),
    documentId: z.string().nullable(),
    objectiveId: z.string().nullable(),
    packageId: z.string().nullable(),
  }),
  organisationId: z.string().nullable(),
  workspaceId: z.string().nullable(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
  resolvedBy: z.string().nullable(),
});
export type ReviewTask = z.infer<typeof reviewTaskSchema>;

// ---------------------------------------------------------------------------
// Organisation-side: packages, alignments, supplementary objectives, coverage
// ---------------------------------------------------------------------------

export const PACKAGE_KINDS = ["lesson", "practice", "assessment"] as const;
export const PACKAGE_STATUSES = ["draft", "approved", "published"] as const;
export type PackageKind = (typeof PACKAGE_KINDS)[number];
export type PackageStatus = (typeof PACKAGE_STATUSES)[number];

export const learningPackageSchema = z.object({
  id: z.string(),
  organisationId: idSchema,
  workspaceId: idSchema,
  curriculumWorkspaceId: idSchema,
  levelId: idSchema,
  trackId: idSchema.nullable(),
  title: z.string(),
  kind: z.enum(PACKAGE_KINDS),
  status: z.enum(PACKAGE_STATUSES),
  version: z.number().int(),
  ownerUid: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LearningPackage = z.infer<typeof learningPackageSchema>;

export const ALIGNMENT_STATUSES = [
  "aligned",
  "partially_aligned",
  "alignment_pending",
  "review_required",
  "outdated",
  "superseded",
  "not_mapped",
] as const;
export type AlignmentStatus = (typeof ALIGNMENT_STATUSES)[number];
export const MEANINGFUL_ALIGNMENT: readonly AlignmentStatus[] = ["aligned", "partially_aligned"];
export const AFFECTED_ALIGNMENT: readonly AlignmentStatus[] = ["review_required", "outdated", "superseded"];

export const contentAlignmentSchema = z.object({
  id: z.string(),
  organisationId: idSchema,
  workspaceId: idSchema,
  contentRef: z.object({ type: z.enum(PACKAGE_KINDS), id: z.string(), version: z.number().int() }),
  packageStatus: z.enum(PACKAGE_STATUSES),
  objectiveId: z.string(),
  revisionId: z.string(),
  strength: z.enum(["full", "partial"]),
  status: z.enum(ALIGNMENT_STATUSES),
  statusReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ContentAlignment = z.infer<typeof contentAlignmentSchema>;

export const supplementaryObjectiveSchema = z.object({
  id: z.string(),
  organisationId: idSchema,
  workspaceId: idSchema,
  curriculumWorkspaceId: idSchema,
  levelId: idSchema,
  trackId: idSchema.nullable(),
  code: z.string().nullable(),
  wording: z.string(),
  relatedObjectiveIds: z.array(z.string()),
  createdAt: z.string(),
  createdBy: z.string(),
});
export type SupplementaryObjective = z.infer<typeof supplementaryObjectiveSchema>;

export const coverageRowSchema = z.object({
  levelId: idSchema,
  trackId: idSchema.nullable(),
  activeObjectives: z.number().int(),
  withoutContent: z.number().int(),
  withLessons: z.number().int(),
  withPractice: z.number().int(),
  withAssessments: z.number().int(),
  withApprovedOrPublished: z.number().int(),
  fullyCovered: z.number().int(),
  affectedByChanges: z.number().int(),
  requiringReview: z.number().int(),
});
export type CoverageRow = z.infer<typeof coverageRowSchema>;

// ---------------------------------------------------------------------------
// Durable events (spec §12) and jobs
// ---------------------------------------------------------------------------

export const CURRICULUM_EVENT_TYPES = [
  "curriculum.source.discovered",
  "curriculum.sync.started",
  "curriculum.sync.completed",
  "curriculum.sync.failed",
  "curriculum.document.discovered",
  "curriculum.document.updated",
  "curriculum.extraction.completed",
  "curriculum.extraction.failed",
  "curriculum.objective.created",
  "curriculum.objective.revision_detected",
  "curriculum.objective.revision_approved",
  "curriculum.objective.superseded",
  "content.alignment.review_required",
  "content.regeneration.requested",
  "curriculum.coverage.updated",
] as const;
export type CurriculumEventType = (typeof CURRICULUM_EVENT_TYPES)[number];

export const CURRICULUM_JOB_TYPES = [
  "curriculum.sync-source",
  "curriculum.extract-document",
  "curriculum.build-change-set",
  "curriculum.apply-change-set",
  "curriculum.rollback-change-set",
  "curriculum.promote-due-versions",
  "content.alignment-impact",
  "curriculum.recompute-coverage",
  "curriculum.scheduler-tick",
] as const;
export type CurriculumJobType = (typeof CURRICULUM_JOB_TYPES)[number];

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "dead"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const curriculumJobSchema = z.object({
  id: z.string(),
  type: z.enum(CURRICULUM_JOB_TYPES),
  payload: z.record(z.string(), z.unknown()),
  status: z.enum(JOB_STATUSES),
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
  runAfter: z.string(),
  leaseUntil: z.string().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type CurriculumJob = z.infer<typeof curriculumJobSchema>;
