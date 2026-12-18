import { describe, expect, it } from "vitest";
import { DEFAULT_COVERAGE_REQUIREMENTS, type ContentAlignment } from "@learnapy/domain";
import { computeCoverage } from "./compute.js";

type A = Pick<ContentAlignment, "objectiveId" | "status" | "strength" | "packageStatus" | "contentRef">;
const al = (objectiveId: string, type: "lesson" | "practice" | "assessment", over: Partial<A> = {}): A => ({
  objectiveId,
  status: "aligned",
  strength: "full",
  packageStatus: "approved",
  contentRef: { type, id: `${type}-${objectiveId}`, version: 1 },
  ...over,
});

describe("computeCoverage", () => {
  const objectives = [
    { id: "o1", levelId: "y7", trackId: "t1" },
    { id: "o2", levelId: "y7", trackId: "t1" },
    { id: "o3", levelId: "y7", trackId: "t1" },
    { id: "o4", levelId: "y7", trackId: "t2" },
  ];

  it("counts distinct objectives and requires lesson + practice + assessment for full coverage", () => {
    const rows = computeCoverage({
      objectives,
      alignments: [
        al("o1", "lesson"),
        al("o1", "practice"),
        al("o1", "assessment"),
        al("o1", "lesson", { contentRef: { type: "lesson", id: "another", version: 1 } }),
        al("o2", "assessment"),
        al("o3", "lesson", { status: "review_required" }),
      ],
      packages: [{ id: "lesson-o3", levelId: "y7", trackId: "t1" }],
      openReviewPackageIds: ["lesson-o3"],
      requirements: DEFAULT_COVERAGE_REQUIREMENTS,
    });
    const t1 = rows.find((r) => r.trackId === "t1")!;
    expect(t1).toEqual({
      levelId: "y7",
      trackId: "t1",
      activeObjectives: 3,
      withoutContent: 1,
      withLessons: 1,
      withPractice: 1,
      withAssessments: 2,
      withApprovedOrPublished: 2,
      fullyCovered: 1,
      affectedByChanges: 1,
      requiringReview: 1,
    });
    expect(rows.find((r) => r.trackId === "t2")).toMatchObject({ activeObjectives: 1, withoutContent: 1, fullyCovered: 0 });
  });

  it("never counts one question (a single assessment item) as full coverage", () => {
    const rows = computeCoverage({ objectives: [objectives[0]!], alignments: [al("o1", "assessment")], packages: [], openReviewPackageIds: [], requirements: DEFAULT_COVERAGE_REQUIREMENTS });
    expect(rows[0]!.fullyCovered).toBe(0);
  });

  it("does not count drafts or partial alignments toward full coverage", () => {
    const rows = computeCoverage({
      objectives: [objectives[0]!],
      alignments: [al("o1", "lesson", { packageStatus: "draft" }), al("o1", "practice"), al("o1", "assessment", { strength: "partial", status: "partially_aligned" })],
      packages: [],
      openReviewPackageIds: [],
      requirements: DEFAULT_COVERAGE_REQUIREMENTS,
    });
    expect(rows[0]).toMatchObject({ withLessons: 1, withApprovedOrPublished: 1, fullyCovered: 0 });
  });
});
