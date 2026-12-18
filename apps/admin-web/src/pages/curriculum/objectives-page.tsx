import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleCheck, FilePlus2, Search, ShieldCheck, TriangleAlert } from "lucide-react";
import type { AlignmentStatus, ContentAlignment, CurriculumVersion, LearningObjective, LearningPackage, ObjectiveRevision, PackageKind, ReviewTask, SupplementaryObjective } from "@learnapy/domain";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Label,
  PageHeader,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@learnapy/ui";
import { useAuth } from "../../auth/auth-context";
import { Mascot } from "../../components/brand";
import { ErrorState, TableSkeleton } from "../../components/states";
import { describeError } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { taxonomyLookup, useCatalog, useCurriculumDetail, useCurriculumScope, type CatalogResponse } from "./catalog";
import { ALIGNMENT_LABEL, ALIGNMENT_VARIANT, CHANGE_LABEL, CHANGE_REASON, CHANGE_VARIANT, DiffText, SourceRefLine } from "./change-format";
import { CurriculumPicker, useSelectedCurriculum } from "./curriculum-shared";

const enc = encodeURIComponent;
const withQuery = (path: string, query: string) => (query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path);

type ObjectiveRow = LearningObjective;
type PackageWithAlignments = LearningPackage & { alignments: ContentAlignment[] };
interface ObjectiveDetail {
  objective: LearningObjective;
  revisions: ObjectiveRevision[];
  versions: CurriculumVersion[];
  alignments: (ContentAlignment & { packageTitle: string | null })[];
  supplementary: SupplementaryObjective[];
  staff: boolean;
}

const ATTENTION: AlignmentStatus[] = ["review_required", "outdated", "superseded"];

function usePackages(workspaceId: string | null, enabled: boolean) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ["curriculum", "packages", workspaceId],
    queryFn: () => api.get<{ packages: PackageWithAlignments[] }>(`/v1/workspaces/${enc(workspaceId!)}/learning-packages`),
    enabled: Boolean(workspaceId) && enabled,
  });
}

function useAlignmentReviews(workspaceId: string | null, enabled: boolean) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ["curriculum", "alignment-reviews", workspaceId],
    queryFn: () => api.get<{ tasks: ReviewTask[] }>(`/v1/workspaces/${enc(workspaceId!)}/alignment-reviews`),
    enabled: Boolean(workspaceId) && enabled,
  });
}

export function ObjectivesPage() {
  const { objectiveId } = useParams();
  const scope = useCurriculumScope();
  return (
    <div className="grid gap-6">
      {objectiveId ? (
        <ObjectiveDetailView objectiveId={objectiveId} />
      ) : (
        <>
          <PageHeader
            eyebrow={scope.workspaceId ? "Curriculum" : "Platform · Official curriculum"}
            title={scope.workspaceId ? "Learning Objectives" : "Objective catalogue"}
            description="Official learning objectives with their verbatim wording, source references, revision history and how your content aligns to them."
          />
          <AlignmentReviewBanner />
          <ObjectiveCatalogue />
        </>
      )}
    </div>
  );
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function ObjectiveCatalogue() {
  const catalog = useCatalog();
  if (catalog.isPending) return <TableSkeleton rows={6} />;
  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => catalog.refetch()} title="Could not load curricula" />;
  if (catalog.data.curricula.length === 0) {
    return <EmptyState illustration={<Mascot pose="peek" size={96} />} title="No curricula yet" description="No official curriculum has been imported yet." />;
  }
  return <CatalogueBody catalog={catalog.data} />;
}

function CatalogueBody({ catalog }: { catalog: CatalogResponse }) {
  const { api } = useAuth();
  const scope = useCurriculumScope();
  const [params, setParams] = useSearchParams();
  const [cwId] = useSelectedCurriculum(catalog);
  const detail = useCurriculumDetail(cwId);
  const t = taxonomyLookup(catalog);
  const level = params.get("level") ?? "";
  const track = params.get("track") ?? "";
  const strand = params.get("strand") ?? "";
  const status = params.get("status") ?? "active";
  const [q, setQ] = useState(params.get("q") ?? "");
  const debouncedQ = useDebounced(q.trim());
  const canReadContent = scope.workspacePermissions.includes("content.read");
  const packages = usePackages(scope.workspaceId, canReadContent);

  const setParam = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        if (key === "cw") ["level", "track", "strand"].forEach((k) => next.delete(k));
        if (key === "level" || key === "track") next.delete("strand");
        return next;
      },
      { replace: true },
    );

  const filterQuery = new URLSearchParams({
    ...(level ? { levelId: level } : {}),
    ...(track ? { trackId: track } : {}),
    ...(strand ? { strand } : {}),
    ...(debouncedQ ? { q: debouncedQ } : {}),
    status,
    limit: "50",
  }).toString();

  const list = useInfiniteQuery({
    queryKey: ["curriculum", "objectives", cwId, filterQuery, scope.query],
    queryFn: ({ pageParam }) =>
      api.get<{ objectives: ObjectiveRow[]; total: number; nextCursor: string | null }>(
        withQuery(`/v1/curriculum/workspaces/${enc(cwId!)}/objectives?${filterQuery}${pageParam ? `&cursor=${pageParam}` : ""}`, scope.query),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Boolean(cwId),
  });

  const linkedByObjective = useMemo(() => {
    const map = new Map<string, ContentAlignment[]>();
    for (const p of packages.data?.packages ?? []) for (const a of p.alignments) map.set(a.objectiveId, [...(map.get(a.objectiveId) ?? []), a]);
    return map;
  }, [packages.data]);

  const scopes = detail.data?.scopes ?? [];
  const strands = scopes.filter((s) => (!level || s.levelId === level) && (!track || (track === "none" ? s.trackId === null : s.trackId === track))).flatMap((s) => s.strands);
  const strandOptions = [...new Map(strands.map((s) => [s.code ?? s.title ?? "", s])).values()].filter((s) => s.code ?? s.title);
  const rows = list.data?.pages.flatMap((p) => p.objectives) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const keep = params.toString();

  return (
    <div className="grid gap-5">
      <Card>
        <CardContent className="grid gap-4 pt-5 md:grid-cols-2 xl:grid-cols-3">
          <CurriculumPicker catalog={catalog} value={cwId} onChange={(id) => setParam("cw", id)} />
          <div className="grid gap-1.5">
            <Label htmlFor="obj-level">Level</Label>
            <Select id="obj-level" value={level} onChange={(e) => setParam("level", e.target.value)}>
              <option value="">All levels</option>
              {(detail.data?.levels ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {t.level(l.id)}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="obj-track">Track</Label>
            <Select id="obj-track" value={track} onChange={(e) => setParam("track", e.target.value)}>
              <option value="">All tracks</option>
              {(detail.data?.tracks ?? []).map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {t.track(tr.id)}
                </option>
              ))}
              {scopes.some((s) => s.trackId === null) ? <option value="none">No track (whole level)</option> : null}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="obj-strand">Strand or section</Label>
            <Select id="obj-strand" value={strand} onChange={(e) => setParam("strand", e.target.value)}>
              <option value="">All strands</option>
              {strandOptions.map((s) => {
                const v = (s.code ?? s.title)!;
                return (
                  <option key={v} value={v}>
                    {[s.code, s.title].filter(Boolean).join(" · ").slice(0, 90)}
                  </option>
                );
              })}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="obj-status">Status</Label>
            <Select id="obj-status" value={status} onChange={(e) => setParam("status", e.target.value === "active" ? "" : e.target.value)}>
              <option value="active">Active</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="all">All approved</option>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="obj-search">Search</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="obj-search"
                type="search"
                className="pl-9"
                placeholder="Code or words in the official wording"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setParam("q", e.target.value.trim());
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-3">
          <div className="grid gap-1">
            <CardTitle>Objectives</CardTitle>
            <CardDescription aria-live="polite">{list.isSuccess ? `Showing ${rows.length} of ${total}` : "Loading…"}</CardDescription>
          </div>
        </CardHeader>
        {list.isPending ? (
          <TableSkeleton rows={6} />
        ) : list.isError ? (
          <CardContent>
            <ErrorState compact error={list.error} onRetry={() => list.refetch()} />
          </CardContent>
        ) : rows.length === 0 ? (
          <CardContent>
            <EmptyState title="No objectives match" description="Try another level, track or search term. Only approved objectives are listed." />
          </CardContent>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">Code</TableHead>
                  <TableHead>Official wording</TableHead>
                  <TableHead>Strand</TableHead>
                  <TableHead>Programme</TableHead>
                  {canReadContent && scope.workspaceId ? <TableHead>Linked content</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((o) => {
                  const linked = linkedByObjective.get(o.id) ?? [];
                  const attention = linked.filter((a) => ATTENTION.includes(a.status));
                  return (
                    <TableRow key={o.id}>
                      <TableCell className="font-mono text-sm font-bold">{o.current?.officialCode ?? "—"}</TableCell>
                      <TableCell>
                        <Link to={`${scope.basePath}/objectives/${enc(o.id)}${keep ? `?${keep}` : ""}`} className="rounded-sm font-semibold text-foreground hover:text-link hover:underline">
                          {o.current?.officialWording}
                        </Link>
                        {o.status !== "active" ? (
                          <Badge variant="neutral" className="ml-2">
                            {o.status}
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell className="min-w-52 max-w-72 text-sm text-muted-foreground">{[o.current?.strand.code, o.current?.strand.title].filter(Boolean).join(" · ") || "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {t.level(o.levelId)} · {t.track(o.trackId)}
                      </TableCell>
                      {canReadContent && scope.workspaceId ? (
                        <TableCell>
                          {linked.length === 0 ? (
                            <span className="text-sm text-muted-foreground">None</span>
                          ) : attention.length ? (
                            <Badge variant="warning">{attention.length} need review</Badge>
                          ) : (
                            <Badge variant="success">
                              {linked.length} item{linked.length === 1 ? "" : "s"}
                            </Badge>
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {list.hasNextPage ? (
              <div className="flex justify-center border-t-2 p-4">
                <Button variant="secondary" onClick={() => list.fetchNextPage()} loading={list.isFetchingNextPage}>
                  Load more
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}

function AlignmentReviewBanner() {
  const scope = useCurriculumScope();
  const canRead = scope.workspacePermissions.includes("content.read");
  const canResolve = scope.workspacePermissions.includes("content.edit") || scope.workspacePermissions.includes("review.decide");
  const reviews = useAlignmentReviews(scope.workspaceId, canRead);
  const { api } = useAuth();
  const qc = useQueryClient();
  const resolve = useMutation({
    mutationFn: ({ taskId, resolution }: { taskId: string; resolution: "confirm" | "partial" | "unmap" }) =>
      api.post(`/v1/workspaces/${enc(scope.workspaceId!)}/alignment-reviews/${enc(taskId)}/resolve`, { resolution }),
    onSuccess: () => {
      toast.success("Alignment review resolved");
      return qc.invalidateQueries({ queryKey: ["curriculum"] });
    },
    onError: (err) => toast.error(describeError(err)),
  });
  const tasks = reviews.data?.tasks ?? [];
  if (!scope.workspaceId || !canRead || tasks.length === 0) return null;
  return (
    <Card className="border-warning bg-warning-soft/40">
      <CardHeader className="flex-row items-center gap-3">
        <TriangleAlert className="size-6 shrink-0 text-warning-text" strokeWidth={2.2} aria-hidden="true" />
        <div className="grid gap-0.5">
          <CardTitle>
            {tasks.length} content alignment review{tasks.length === 1 ? "" : "s"}
          </CardTitle>
          <CardDescription>The official curriculum changed. Affected content keeps its last approved version until you review it.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3">
          {tasks.map((task) => (
            <li key={task.id} className="flex flex-col gap-3 rounded-lg border-2 border-border bg-surface p-4 md:flex-row md:items-center md:justify-between">
              <div className="grid gap-1">
                <p className="font-bold">{task.title}</p>
                <p className="text-sm text-muted-foreground">{task.detail}</p>
                {task.priority === "high" ? <Badge variant="danger" className="w-fit">Published content affected</Badge> : null}
              </div>
              {canResolve ? (
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button size="sm" onClick={() => resolve.mutate({ taskId: task.id, resolution: "confirm" })} disabled={resolve.isPending}>
                    Still aligned
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => resolve.mutate({ taskId: task.id, resolution: "partial" })} disabled={resolve.isPending}>
                    Partially aligned
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => resolve.mutate({ taskId: task.id, resolution: "unmap" })} disabled={resolve.isPending}>
                    Remove mapping
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const revNumber = (revisionId: string) => Number(/--r(\d+)$/.exec(revisionId)?.[1] ?? 0);

function ObjectiveDetailView({ objectiveId }: { objectiveId: string }) {
  const { api } = useAuth();
  const scope = useCurriculumScope();
  const [params] = useSearchParams();
  const catalog = useCatalog();
  const t = taxonomyLookup(catalog.data);
  const detail = useQuery({
    queryKey: ["curriculum", "objective", objectiveId, scope.query],
    queryFn: () => api.get<ObjectiveDetail>(withQuery(`/v1/curriculum/objectives/${enc(objectiveId)}`, scope.query)),
  });
  const back = `${scope.basePath}/objectives${params.toString() ? `?${params}` : ""}`;

  return (
    <div className="grid gap-6">
      <Link to={back} className="inline-flex w-fit items-center gap-1.5 rounded-sm text-sm font-bold text-link hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> All objectives
      </Link>
      {detail.isPending ? (
        <TableSkeleton rows={5} />
      ) : detail.isError ? (
        <ErrorState error={detail.error} onRetry={() => detail.refetch()} title="Could not load this objective" />
      ) : (
        <ObjectiveDetailBody data={detail.data} t={t} catalog={catalog.data} />
      )}
    </div>
  );
}

function ObjectiveDetailBody({ data, t, catalog }: { data: ObjectiveDetail; t: ReturnType<typeof taxonomyLookup>; catalog: CatalogResponse | undefined }) {
  const scope = useCurriculumScope();
  const o = data.objective;
  const current = data.revisions.find((r) => r.id === o.currentRevisionId) ?? data.revisions[0];
  const cw = catalog?.curricula.find((c) => c.id === o.curriculumWorkspaceId);
  const ordered = [...data.revisions].sort((a, b) => b.revisionNumber - a.revisionNumber);
  const [rightId, setRight] = useState(ordered[0]?.id ?? "");
  const [leftId, setLeft] = useState(ordered[1]?.id ?? ordered[0]?.id ?? "");
  const left = ordered.find((r) => r.id === leftId);
  const right = ordered.find((r) => r.id === rightId);
  const canCreate = scope.workspacePermissions.includes("content.create") && Boolean(cw?.linked);
  const kinds = new Set(data.alignments.filter((a) => a.status === "aligned" || a.status === "partially_aligned").map((a) => a.contentRef.type));

  return (
    <>
      <PageHeader
        eyebrow={cw ? t.curriculum(cw) : o.curriculumWorkspaceId}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {o.current?.officialCode ? <span className="rounded-md border-2 border-border bg-sunken px-2.5 py-0.5 font-mono text-xl">{o.current.officialCode}</span> : null}
            <span>Learning objective</span>
          </span>
        }
        description={`${t.level(o.levelId)} · ${t.track(o.trackId)}${o.current?.strand.title ? ` · ${o.current.strand.title}` : ""}`}
        actions={canCreate ? <CreatePackageDialog objective={o} /> : null}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader>
            <CardTitle>Official wording</CardTitle>
            <CardDescription>Stored verbatim from the official document. Simplified wording is not shown until reuse of the official text is confirmed.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <blockquote className="rounded-lg border-l-4 border-primary bg-sunken/50 px-4 py-3 text-lg font-semibold leading-relaxed" lang={o.current?.language}>
              {o.current?.officialWording}
            </blockquote>
            {current ? (
              <p className="text-sm">
                Source: <SourceRefLine sourceRef={current.sourceRef} />
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <Badge variant={o.status === "active" ? "success" : "neutral"}>{o.status}</Badge>
              </dd>
              <dt className="text-muted-foreground">Strand</dt>
              <dd className="font-semibold">{[o.current?.strand.code, o.current?.strand.title].filter(Boolean).join(" · ") || "—"}</dd>
              {o.current?.topic ? (
                <>
                  <dt className="text-muted-foreground">Topic</dt>
                  <dd className="font-semibold">{o.current.topic}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">Revision</dt>
              <dd className="font-semibold">{current ? `r${current.revisionNumber}` : "—"}</dd>
              <dt className="text-muted-foreground">Extraction</dt>
              <dd className="font-semibold">
                {current ? `${current.extraction.provider} · ${Math.round(current.extraction.confidence * 100)}% confidence` : "—"}
              </dd>
              <dt className="text-muted-foreground">Verified</dt>
              <dd className="flex flex-wrap gap-1.5">
                <Badge variant={current?.sourceVerified ? "success" : "neutral"}>
                  <ShieldCheck aria-hidden="true" /> Source {current?.sourceVerified ? "verified" : "unverified"}
                </Badge>
                <Badge variant={current?.extractionVerified ? "success" : "neutral"}>
                  <CircleCheck aria-hidden="true" /> Extraction {current?.extractionVerified ? "reviewed" : "unreviewed"}
                </Badge>
              </dd>
              <dt className="text-muted-foreground">Stable ID</dt>
              <dd className="break-all font-mono text-xs">{o.id}</dd>
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Revision history</CardTitle>
          <CardDescription>Revisions are never overwritten. Learner progress recorded against an earlier revision keeps pointing at it.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <ol className="grid gap-2">
            {ordered.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border-2 border-border px-3 py-2 text-sm">
                <span className="font-mono font-bold">r{r.revisionNumber}</span>
                <Badge variant={CHANGE_VARIANT[r.changeType]}>{CHANGE_LABEL[r.changeType]}</Badge>
                <Badge variant={r.status === "current" ? "success" : "neutral"}>{r.status}</Badge>
                <span className="text-muted-foreground">{r.approvedAt ? `Approved ${formatDateTime(r.approvedAt)}` : "Not approved"}</span>
              </li>
            ))}
          </ol>
          {ordered.length > 1 ? (
            <div className="grid gap-4">
              <div className="flex flex-wrap gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="cmp-left">Compare</Label>
                  <Select id="cmp-left" value={leftId} onChange={(e) => setLeft(e.target.value)} className="min-w-40">
                    {ordered.map((r) => (
                      <option key={r.id} value={r.id}>
                        Revision r{r.revisionNumber}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="cmp-right">With</Label>
                  <Select id="cmp-right" value={rightId} onChange={(e) => setRight(e.target.value)} className="min-w-40">
                    {ordered.map((r) => (
                      <option key={r.id} value={r.id}>
                        Revision r{r.revisionNumber}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              {left && right ? <RevisionComparison left={left} right={right} t={t} /> : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Only one revision exists, so there is nothing to compare yet.</p>
          )}
        </CardContent>
      </Card>

      {scope.workspaceId ? (
        <Card>
          <CardHeader>
            <CardTitle>Linked content in this workspace</CardTitle>
            <CardDescription>
              Coverage for this objective: {kinds.size ? [...kinds].map((k) => k).join(", ") : "no aligned content yet"}.
            </CardDescription>
          </CardHeader>
          {data.alignments.length === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">No content in this workspace is mapped to this objective.</p>
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Package</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Package status</TableHead>
                  <TableHead>Strength</TableHead>
                  <TableHead>Alignment</TableHead>
                  <TableHead>Mapped to</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.alignments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-bold">{a.packageTitle ?? a.contentRef.id}</TableCell>
                    <TableCell className="capitalize">{a.contentRef.type}</TableCell>
                    <TableCell className="capitalize">{a.packageStatus}</TableCell>
                    <TableCell className="capitalize">{a.strength}</TableCell>
                    <TableCell>
                      <Badge variant={ALIGNMENT_VARIANT[a.status]}>{ALIGNMENT_LABEL[a.status]}</Badge>
                      {a.statusReason ? <span className="mt-1 block text-xs text-muted-foreground">{a.statusReason}</span> : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      r{revNumber(a.revisionId)}
                      {a.revisionId !== o.currentRevisionId ? <span className="block font-sans text-muted-foreground">earlier revision</span> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      ) : null}

      {data.supplementary.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Organisation supplementary objectives</CardTitle>
            <CardDescription>Added by your organisation; they are not part of the official curriculum.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {data.supplementary.map((s) => (
                <li key={s.id} className="rounded-md border-2 border-dashed border-border-strong px-3 py-2">
                  {s.code ? <span className="font-mono font-bold">{s.code} · </span> : null}
                  {s.wording}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

function RevisionComparison({ left, right, t }: { left: ObjectiveRevision; right: ObjectiveRevision; t: ReturnType<typeof taxonomyLookup> }) {
  const [older, newer] = left.revisionNumber <= right.revisionNumber ? [left, right] : [right, left];
  const facts = (r: ObjectiveRevision) => [
    ["Code", r.officialCode ?? "—"],
    ["Strand", [r.strand.code, r.strand.title].filter(Boolean).join(" · ") || "—"],
    ["Programme", `${t.level(r.levelId)} · ${t.track(r.trackId)}`],
  ];
  return (
    <div className="grid gap-4">
      {older.id !== newer.id ? (
        <Alert variant="info" title={`Why r${newer.revisionNumber} was created: ${CHANGE_LABEL[newer.changeType]}`}>
          {CHANGE_REASON[newer.changeType]}
        </Alert>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {[older, newer].map((r, i) => (
          <section key={r.id} aria-label={`Revision r${r.revisionNumber}`} className="grid content-start gap-3 rounded-lg border-2 border-border p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold">Revision r{r.revisionNumber}</h3>
              <Badge variant={r.status === "current" ? "success" : "neutral"}>{r.status}</Badge>
            </div>
            <DiffText before={older.officialWording} after={newer.officialWording} side={i === 0 ? "before" : "after"} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              {facts(r).map(([k, v], idx) => {
                const changed = facts(older)[idx]![1] !== facts(newer)[idx]![1];
                return (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className={changed ? "font-bold text-warning-text" : "font-semibold"}>{v}</dd>
                  </div>
                );
              })}
            </dl>
            <p className="text-xs">
              <SourceRefLine sourceRef={r.sourceRef} />
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}

function CreatePackageDialog({ objective }: { objective: LearningObjective }) {
  const { api } = useAuth();
  const scope = useCurriculumScope();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<PackageKind>("lesson");
  const [error, setError] = useState<string | undefined>();
  const create = useMutation({
    mutationFn: async () => {
      const ws = enc(scope.workspaceId!);
      const { package: pkg } = await api.post<{ package: LearningPackage }>(`/v1/workspaces/${ws}/learning-packages`, {
        title: title.trim(),
        kind,
        curriculumWorkspaceId: objective.curriculumWorkspaceId,
        levelId: objective.levelId,
        trackId: objective.trackId,
      });
      await api.put(`/v1/workspaces/${ws}/learning-packages/${enc(pkg.id)}/alignments`, { alignments: [{ objectiveId: objective.id, strength: "full" }] });
      return pkg;
    },
    onSuccess: () => {
      toast.success("Draft package created and mapped to this objective");
      setOpen(false);
      setTitle("");
      return qc.invalidateQueries({ queryKey: ["curriculum"] });
    },
    onError: (err) => setError(describeError(err)),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>
        <FilePlus2 aria-hidden="true" /> New package for this objective
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New learning package</DialogTitle>
          <DialogDescription>
            Creates a draft package in this workspace, already set to this curriculum, level and track, and mapped to this objective. Authoring the package
            content arrives in Phase 3.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(undefined);
            if (title.trim().length < 2) return setError("Enter a title of at least 2 characters");
            create.mutate();
          }}
        >
          <Field id="pkg-title" label="Title" error={error}>
            {(aria) => <Input {...aria} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />}
          </Field>
          <div className="grid gap-1.5">
            <Label htmlFor="pkg-kind">Type</Label>
            <Select id="pkg-kind" value={kind} onChange={(e) => setKind(e.target.value as PackageKind)}>
              <option value="lesson">Lesson</option>
              <option value="practice">Practice</option>
              <option value="assessment">Assessment</option>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create draft
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
