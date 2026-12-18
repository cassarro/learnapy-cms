import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  localName,
  type CoverageRow,
  type CurriculumVersion,
  type CurriculumWorkspace,
  type Framework,
  type Jurisdiction,
  type Level,
  type PlatformPermission,
  type Stage,
  type Subject,
  type Track,
} from "@learnapy/domain";
import { useLocation } from "react-router";
import { useAuth } from "../../auth/auth-context";
import { useOptionalWorkspace, useSession } from "../../session/session";

const enc = encodeURIComponent;

export interface CatalogVersion {
  id: string;
  scopeKey: string;
  levelId: string;
  trackId: string | null;
  label: string;
  academicYear: string | null;
  status: CurriculumVersion["status"];
  effectiveFrom: string | null;
  objectiveCount: number;
}

export type CatalogCurriculum = CurriculumWorkspace & {
  linked: boolean;
  activeObjectives: number;
  pendingChangeSets: number | null;
  versions: CatalogVersion[];
};

export interface CatalogResponse {
  curricula: CatalogCurriculum[];
  jurisdictions: Jurisdiction[];
  frameworks: Framework[];
  subjects: Subject[];
  stages: Stage[];
  levels: Level[];
  tracks: Track[];
  staff: boolean;
}

export interface CurriculumDetailResponse {
  curriculum: CurriculumWorkspace;
  subject: Subject | null;
  stage: Stage | null;
  framework: Framework | null;
  levels: Level[];
  tracks: Track[];
  scopes: { levelId: string; trackId: string | null; count: number; strands: { code: string | null; title: string | null; count: number }[] }[];
  versions: CurriculumVersion[];
  staff: boolean;
}

export interface CoverageSnapshot {
  workspaceId: string;
  curriculumWorkspaceId: string;
  rows: CoverageRow[];
  computedAt: string;
}

/**
 * Where curriculum pages are being viewed from: an organisation workspace
 * (`/w/:id/...`, data read through that workspace) or the platform area
 * (`/platform/...`, curriculum staff only).
 */
export function useCurriculumScope() {
  const me = useSession();
  const ws = useOptionalWorkspace();
  const inPlatform = useLocation().pathname.startsWith("/platform");
  const workspaceId = inPlatform ? null : (ws?.workspace.id ?? null);
  const can = (p: PlatformPermission) => me.platformPermissions.includes(p);
  return {
    workspaceId,
    basePath: workspaceId ? `/w/${workspaceId}` : "/platform",
    staff: can("canonical.read"),
    canManageSources: can("canonical.sources.manage"),
    canReview: can("canonical.review"),
    workspacePermissions: workspaceId ? (ws?.permissions ?? []) : [],
    /** Query suffix that scopes canonical reads to the current organisation workspace. */
    query: workspaceId ? `workspaceId=${enc(workspaceId)}` : "",
  };
}

const withQuery = (path: string, query: string) => (query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path);

export function useCatalog() {
  const { api } = useAuth();
  const { query } = useCurriculumScope();
  return useQuery({
    queryKey: ["curriculum", "catalog", query],
    queryFn: () => api.get<CatalogResponse>(withQuery("/v1/curriculum/catalog", query)),
    staleTime: 30_000,
  });
}

export function useCurriculumDetail(cwId: string | null) {
  const { api } = useAuth();
  const { query } = useCurriculumScope();
  return useQuery({
    queryKey: ["curriculum", "detail", cwId, query],
    queryFn: () => api.get<CurriculumDetailResponse>(withQuery(`/v1/curriculum/workspaces/${enc(cwId!)}`, query)),
    enabled: Boolean(cwId),
  });
}

export function useCoverage(workspaceId: string | null) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ["curriculum", "coverage", workspaceId],
    queryFn: () => api.get<{ coverage: CoverageSnapshot[] }>(`/v1/workspaces/${enc(workspaceId!)}/coverage`),
    enabled: Boolean(workspaceId),
  });
}

export function useCurriculumLinks(workspaceId: string) {
  const { api } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (curriculumWorkspaceIds: string[]) => api.put<{ curriculumWorkspaceIds: string[] }>(`/v1/workspaces/${enc(workspaceId)}/curriculum-links`, { curriculumWorkspaceIds }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["curriculum"] }), qc.invalidateQueries({ queryKey: ["me"] })]),
  });
}

/** Display helpers. Names always come from taxonomy data, never from code. */
export function taxonomyLookup(data: Pick<CatalogResponse, "subjects" | "stages" | "levels" | "tracks" | "frameworks" | "jurisdictions"> | undefined) {
  const find = <T extends { id: string }>(list: T[] | undefined, id: string | null | undefined) => (id ? list?.find((x) => x.id === id) : undefined);
  return {
    subject: (id: string) => localName(find(data?.subjects, id)?.names ?? {}) || id,
    stage: (id: string) => localName(find(data?.stages, id)?.names ?? {}) || id,
    level: (id: string) => localName(find(data?.levels, id)?.names ?? {}) || id,
    track: (id: string | null) => (id ? localName(find(data?.tracks, id)?.names ?? {}) || id : "All tracks"),
    framework: (id: string) => find(data?.frameworks, id)?.name ?? id,
    jurisdiction: (id: string) => find(data?.jurisdictions, id)?.name ?? id,
    curriculum: (cw: Pick<CurriculumWorkspace, "subjectId" | "stageId">) =>
      `${localName(find(data?.subjects, cw.subjectId)?.names ?? {}) || cw.subjectId} · ${localName(find(data?.stages, cw.stageId)?.names ?? {}) || cw.stageId}`,
  };
}

export const VERSION_STATUS_LABEL: Record<CurriculumVersion["status"], string> = {
  candidate: "Candidate",
  future: "Approved · future",
  current: "Current",
  superseded: "Superseded",
  rejected: "Rejected",
  rolled_back: "Rolled back",
  withdrawn: "Withdrawn",
};

export const VERSION_STATUS_VARIANT: Record<CurriculumVersion["status"], "success" | "sky" | "neutral" | "warning" | "danger" | "gold"> = {
  candidate: "warning",
  future: "sky",
  current: "success",
  superseded: "neutral",
  rejected: "danger",
  rolled_back: "gold",
  withdrawn: "neutral",
};
