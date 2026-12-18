import {
  AFFECTED_ALIGNMENT,
  MEANINGFUL_ALIGNMENT,
  type ContentAlignment,
  type CoverageRequirements,
  type CoverageRow,
  type LearningPackage,
} from "@learnapy/domain";

export interface CoverageObjective {
  id: string;
  levelId: string;
  trackId: string | null;
}

export interface CoverageInput {
  objectives: CoverageObjective[];
  alignments: Pick<ContentAlignment, "objectiveId" | "status" | "strength" | "packageStatus" | "contentRef">[];
  packages: Pick<LearningPackage, "id" | "levelId" | "trackId">[];
  openReviewPackageIds: string[];
  requirements: CoverageRequirements;
}

const rowKey = (levelId: string, trackId: string | null) => `${levelId}__${trackId ?? ""}`;

/**
 * Coverage per level and track for one organisation workspace and one curriculum
 * (docs/CURRICULUM-ENGINE.md §10). Counts distinct active objectives; only
 * meaningful alignments count, and a single item never makes an objective "fully covered".
 */
export function computeCoverage(input: CoverageInput): CoverageRow[] {
  const byObjective = new Map<string, CoverageInput["alignments"]>();
  for (const a of input.alignments) byObjective.set(a.objectiveId, [...(byObjective.get(a.objectiveId) ?? []), a]);
  const rows = new Map<string, CoverageRow>();
  const row = (levelId: string, trackId: string | null): CoverageRow => {
    const k = rowKey(levelId, trackId);
    let r = rows.get(k);
    if (!r) {
      r = { levelId, trackId, activeObjectives: 0, withoutContent: 0, withLessons: 0, withPractice: 0, withAssessments: 0, withApprovedOrPublished: 0, fullyCovered: 0, affectedByChanges: 0, requiringReview: 0 };
      rows.set(k, r);
    }
    return r;
  };
  const req = input.requirements;

  for (const o of input.objectives) {
    const r = row(o.levelId, o.trackId);
    r.activeObjectives++;
    const all = byObjective.get(o.id) ?? [];
    const meaningful = all.filter((a) => MEANINGFUL_ALIGNMENT.includes(a.status));
    if (meaningful.length === 0) r.withoutContent++;
    if (meaningful.some((a) => a.contentRef.type === "lesson")) r.withLessons++;
    if (meaningful.some((a) => a.contentRef.type === "practice")) r.withPractice++;
    if (meaningful.some((a) => a.contentRef.type === "assessment")) r.withAssessments++;
    if (meaningful.some((a) => a.packageStatus !== "draft")) r.withApprovedOrPublished++;
    if (all.some((a) => AFFECTED_ALIGNMENT.includes(a.status))) r.affectedByChanges++;

    const qualifying = meaningful.filter(
      (a) => (!req.requireApproved || a.packageStatus !== "draft") && (!req.requireFullStrength || a.strength === "full"),
    );
    const count = (type: string) => new Set(qualifying.filter((a) => a.contentRef.type === type).map((a) => a.contentRef.id)).size;
    const minimumsSet = req.minLessons + req.minPractice + req.minAssessments > 0;
    if (minimumsSet && count("lesson") >= req.minLessons && count("practice") >= req.minPractice && count("assessment") >= req.minAssessments) {
      r.fullyCovered++;
    }
  }

  const open = new Set(input.openReviewPackageIds);
  for (const p of input.packages) if (open.has(p.id)) row(p.levelId, p.trackId).requiringReview++;
  return [...rows.values()].sort((a, b) => rowKey(a.levelId, a.trackId).localeCompare(rowKey(b.levelId, b.trackId)));
}
