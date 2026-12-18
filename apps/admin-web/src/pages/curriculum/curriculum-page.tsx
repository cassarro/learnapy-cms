import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ArrowRight, BookOpen, Layers, ListChecks, Settings2 } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Label,
  PageHeader,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@learnapy/ui";
import { Mascot } from "../../components/brand";
import { ErrorState, TableSkeleton } from "../../components/states";
import { describeError } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/format";
import { AdminPanel } from "./admin-panel";
import {
  taxonomyLookup,
  useCatalog,
  useCoverage,
  useCurriculumDetail,
  useCurriculumLinks,
  useCurriculumScope,
  VERSION_STATUS_LABEL,
  VERSION_STATUS_VARIANT,
  type CatalogCurriculum,
  type CatalogResponse,
} from "./catalog";
import { CurriculumPicker, Stat, TabNav, useSelectedCurriculum, type TabDef } from "./curriculum-shared";

const ORG_TABS: TabDef[] = [
  { id: "overview", label: "Overview" },
  { id: "explorer", label: "Explorer" },
  { id: "versions", label: "Versions" },
  { id: "coverage", label: "Coverage" },
];
const STAFF_TABS: TabDef[] = [
  { id: "overview", label: "Overview" },
  { id: "explorer", label: "Explorer" },
  { id: "versions", label: "Versions" },
  { id: "changes", label: "Changes" },
  { id: "sources", label: "Sources" },
  { id: "sync", label: "Sync history" },
  { id: "health", label: "Source health" },
];
const ADMIN_TABS = new Set(["changes", "sources", "sync", "health"]);

export function CurriculumPage() {
  const scope = useCurriculumScope();
  const { tab = "overview" } = useParams();
  const platform = scope.workspaceId === null;
  const tabs = platform ? STAFF_TABS : ORG_TABS;
  const base = `${scope.basePath}/curriculum`;
  if (!tabs.some((t) => t.id === tab)) return <Navigate to={`${base}/overview`} replace />;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow={platform ? "Platform · Official curriculum" : "Curriculum"}
        title="Curriculum"
        description={
          platform
            ? "Official curricula maintained centrally: sources, imports, versions and detected changes awaiting review."
            : "Official curricula available to this workspace, their approved versions and how well your content covers them."
        }
      />
      <TabNav tabs={tabs} base={base} label="Curriculum sections" />
      {tab === "overview" ? <OverviewPanel /> : null}
      {tab === "explorer" ? <ExplorerPanel /> : null}
      {tab === "versions" ? <VersionsPanel /> : null}
      {tab === "coverage" ? <CoveragePanel /> : null}
      {ADMIN_TABS.has(tab) ? <AdminPanel tab={tab} /> : null}
    </div>
  );
}

function CatalogGate({ children }: { children: (catalog: CatalogResponse) => React.ReactNode }) {
  const catalog = useCatalog();
  if (catalog.isPending) {
    return (
      <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading curricula">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => catalog.refetch()} title="Could not load curricula" />;
  if (catalog.data.curricula.length === 0) {
    return (
      <EmptyState
        illustration={<Mascot pose="peek" size={96} />}
        title="No curricula yet"
        description="Curriculum administrators import official curricula from the platform area. Nothing has been imported yet."
      />
    );
  }
  return <>{children(catalog.data)}</>;
}

function OverviewPanel() {
  const scope = useCurriculumScope();
  return (
    <CatalogGate>
      {(catalog) => {
        const t = taxonomyLookup(catalog);
        const linked = catalog.curricula.filter((c) => c.linked);
        const shown = scope.workspaceId ? [...linked, ...catalog.curricula.filter((c) => !c.linked)] : catalog.curricula;
        const pending = catalog.curricula.reduce((n, c) => n + (c.pendingChangeSets ?? 0), 0);
        const active = (scope.workspaceId ? linked : catalog.curricula).reduce((n, c) => n + c.activeObjectives, 0);
        return (
          <div className="grid gap-6">
            <div className="grid gap-3 sm:grid-cols-3">
              {scope.workspaceId ? (
                <Stat label="Selected curricula" value={linked.length} hint={`of ${catalog.curricula.length} available`} />
              ) : (
                <Stat label="Curricula" value={catalog.curricula.length} hint={`${new Set(catalog.curricula.map((c) => c.jurisdictionId)).size} jurisdiction(s)`} />
              )}
              <Stat label="Active objectives" value={active} hint={scope.workspaceId ? "in selected curricula" : "approved and current"} />
              {catalog.staff ? (
                <Stat label="Changes awaiting review" value={pending} hint={pending ? "Open the Changes tab" : "Nothing needs attention"} />
              ) : (
                <Stat label="Approved versions" value={(scope.workspaceId ? linked : catalog.curricula).reduce((n, c) => n + c.versions.length, 0)} />
              )}
            </div>
            {scope.workspaceId ? <SelectionBar catalog={catalog} /> : null}
            {scope.workspaceId && linked.length === 0 ? (
              <Alert variant="info" title="This workspace has not selected a curriculum">
                Select the official curricula your team writes content for. Objectives, coverage and content alignment are then organised around them.
              </Alert>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              {shown.map((c) => (
                <CurriculumCard key={c.id} curriculum={c} catalog={catalog} label={t.curriculum(c)} />
              ))}
            </div>
          </div>
        );
      }}
    </CatalogGate>
  );
}

function CurriculumCard({ curriculum: c, catalog, label }: { curriculum: CatalogCurriculum; catalog: CatalogResponse; label: string }) {
  const scope = useCurriculumScope();
  const t = taxonomyLookup(catalog);
  const versions = [...c.versions].sort((a, b) => t.track(a.trackId).localeCompare(t.track(b.trackId)));
  const q = `?cw=${encodeURIComponent(c.id)}`;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="size-5 shrink-0 text-grow-text" strokeWidth={2.2} aria-hidden="true" />
            <span className="truncate">{label}</span>
          </CardTitle>
          <CardDescription>
            {t.jurisdiction(c.jurisdictionId)} · {t.framework(c.frameworkId)}
          </CardDescription>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          {scope.workspaceId && c.linked ? <Badge variant="success">Selected</Badge> : null}
          <Badge variant="outline">{c.language.toUpperCase()}</Badge>
          {c.pendingChangeSets ? <Badge variant="warning">{c.pendingChangeSets} to review</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          <span className="text-2xl font-extrabold tabular-nums text-foreground">{c.activeObjectives}</span> active objectives across {c.levelIds.length} level
          {c.levelIds.length === 1 ? "" : "s"} and {c.trackIds.length || "no"} track{c.trackIds.length === 1 ? "" : "s"}.
        </p>
        {versions.length ? (
          <ul className="grid gap-2" aria-label={`Approved versions of ${label}`}>
            {versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border-2 border-border bg-sunken/40 px-3 py-2 text-sm">
                <span className="min-w-0 font-bold">
                  {t.level(v.levelId)} · {t.track(v.trackId)}
                  {v.academicYear ? <span className="font-semibold text-muted-foreground"> · {v.academicYear}</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs font-semibold tabular-nums text-muted-foreground">{v.objectiveCount} objectives</span>
                  <Badge variant={VERSION_STATUS_VARIANT[v.status]}>
                    {VERSION_STATUS_LABEL[v.status]}
                    {v.status === "future" && v.effectiveFrom ? ` from ${formatDate(v.effectiveFrom)}` : ""}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-md border-2 border-dashed border-border-strong px-3 py-3 text-sm text-muted-foreground">No approved version has been imported yet.</p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="secondary" size="sm">
            <Link to={`${scope.basePath}/curriculum/explorer${q}`}>
              <Layers aria-hidden="true" /> Explore structure
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to={`${scope.basePath}/objectives${q}`}>
              <ListChecks aria-hidden="true" /> Learning objectives <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function SelectionBar({ catalog }: { catalog: CatalogResponse }) {
  const scope = useCurriculumScope();
  const canManage = scope.workspacePermissions.includes("curriculum.manage");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const save = useCurriculumLinks(scope.workspaceId!);
  const t = taxonomyLookup(catalog);
  if (!canManage) return null;
  const openDialog = () => {
    setPicked(new Set(catalog.curricula.filter((c) => c.linked).map((c) => c.id)));
    setOpen(true);
  };
  const submit = () =>
    save.mutate([...picked], {
      onSuccess: () => {
        toast.success("Curriculum selection saved");
        setOpen(false);
      },
      onError: (err) => toast.error(describeError(err)),
    });
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-border bg-surface px-4 py-3">
      <p className="text-sm text-muted-foreground">Choose which official curricula this workspace creates content for.</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <Button variant="secondary" size="sm" onClick={openDialog}>
          <Settings2 aria-hidden="true" /> Manage selection
        </Button>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Curricula for this workspace</DialogTitle>
            <DialogDescription>Official curricula are shared across organisations; selecting one does not copy it.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-3 py-2">
            {catalog.curricula.map((c) => {
              const id = `pick-${c.id}`;
              return (
                <li key={c.id} className="flex items-start gap-3">
                  <Checkbox
                    id={id}
                    checked={picked.has(c.id)}
                    onCheckedChange={(v) =>
                      setPicked((prev) => {
                        const next = new Set(prev);
                        if (v === true) next.add(c.id);
                        else next.delete(c.id);
                        return next;
                      })
                    }
                  />
                  <Label htmlFor={id} className="grid gap-0.5">
                    <span>{t.curriculum(c)}</span>
                    <span className="text-xs font-semibold text-muted-foreground">{t.jurisdiction(c.jurisdictionId)}</span>
                  </Label>
                </li>
              );
            })}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} loading={save.isPending}>
              Save selection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ExplorerPanel() {
  const scope = useCurriculumScope();
  return (
    <CatalogGate>
      {(catalog) => <ExplorerBody catalog={catalog} basePath={scope.basePath} />}
    </CatalogGate>
  );
}

function ExplorerBody({ catalog, basePath }: { catalog: CatalogResponse; basePath: string }) {
  const [cwId, setCw] = useSelectedCurriculum(catalog);
  const detail = useCurriculumDetail(cwId);
  const t = taxonomyLookup(catalog);
  return (
    <div className="grid gap-5">
      <CurriculumPicker catalog={catalog} value={cwId} onChange={setCw} />
      {detail.isPending ? (
        <TableSkeleton rows={5} />
      ) : detail.isError ? (
        <ErrorState error={detail.error} onRetry={() => detail.refetch()} title="Could not load this curriculum" />
      ) : (
        <div className="grid gap-5">
          {detail.data.levels.map((level) => {
            const tracks = detail.data.tracks.length ? detail.data.tracks.map((tr) => tr.id as string | null) : [null];
            const scopes = detail.data.scopes.filter((s) => s.levelId === level.id);
            const extra = scopes.filter((s) => !tracks.includes(s.trackId)).map((s) => s.trackId);
            return (
              <Card key={level.id}>
                <CardHeader>
                  <CardTitle>{t.level(level.id)}</CardTitle>
                  <CardDescription>
                    {scopes.reduce((n, s) => n + s.count, 0)} active objectives in {scopes.length} programme{scopes.length === 1 ? "" : "s"}.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 md:grid-cols-2">
                  {[...extra, ...tracks].map((trackId) => {
                    const s = scopes.find((x) => x.trackId === trackId);
                    const params = new URLSearchParams({ cw: cwId!, level: level.id, ...(trackId ? { track: trackId } : { track: "none" }) });
                    return (
                      <section key={trackId ?? "all"} aria-label={`${t.level(level.id)}, ${t.track(trackId)}`} className="grid content-start gap-2 rounded-lg border-2 border-border p-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-extrabold">{t.track(trackId)}</h3>
                          {s ? <Badge variant="success">{s.count} objectives</Badge> : <Badge variant="neutral">No approved version</Badge>}
                        </div>
                        {s ? (
                          <ul className="grid gap-1 text-sm">
                            {s.strands.map((st) => {
                              const p = new URLSearchParams(params);
                              if (st.code ?? st.title) p.set("strand", (st.code ?? st.title)!);
                              return (
                                <li key={`${st.code}|${st.title}`}>
                                  <Link to={`${basePath}/objectives?${p}`} className="flex items-center justify-between gap-3 rounded-sm py-1 hover:underline">
                                    <span className="min-w-0">
                                      {st.code ? <span className="font-bold">{st.code}</span> : null}
                                      {st.code && st.title ? " · " : null}
                                      <span className="text-muted-foreground">{st.title ?? (st.code ? "" : "Ungrouped")}</span>
                                    </span>
                                    <span className="shrink-0 text-xs font-bold tabular-nums text-muted-foreground">{st.count}</span>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="text-sm text-muted-foreground">Upload and approve the official document for this programme to populate it.</p>
                        )}
                      </section>
                    );
                  })}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function VersionsPanel() {
  return <CatalogGate>{(catalog) => <VersionsBody catalog={catalog} />}</CatalogGate>;
}

function VersionsBody({ catalog }: { catalog: CatalogResponse }) {
  const [cwId, setCw] = useSelectedCurriculum(catalog);
  const detail = useCurriculumDetail(cwId);
  const t = taxonomyLookup(catalog);
  return (
    <div className="grid gap-5">
      <CurriculumPicker catalog={catalog} value={cwId} onChange={setCw} />
      <Card>
        <CardHeader>
          <CardTitle>Versions</CardTitle>
          <CardDescription>
            Each approved import of an official document is a version. A newer upload never becomes current until a reviewer approves it, and earlier versions are kept for history and rollback.
          </CardDescription>
        </CardHeader>
        {detail.isPending ? (
          <TableSkeleton />
        ) : detail.isError ? (
          <CardContent>
            <ErrorState compact error={detail.error} onRetry={() => detail.refetch()} />
          </CardContent>
        ) : detail.data.versions.length === 0 ? (
          <CardContent>
            <EmptyState title="No versions yet" description="No document for this curriculum has been imported and approved." />
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Programme</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Academic year</TableHead>
                <TableHead>Objectives</TableHead>
                <TableHead>Effective from</TableHead>
                <TableHead>Approved</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.data.versions.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-bold">
                    {t.level(v.levelId)} · {t.track(v.trackId)}
                    <span className="block text-xs font-semibold text-muted-foreground">{v.label}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={VERSION_STATUS_VARIANT[v.status]}>{VERSION_STATUS_LABEL[v.status]}</Badge>
                  </TableCell>
                  <TableCell>{v.academicYear ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{v.objectiveCount}</TableCell>
                  <TableCell>{v.effectiveFrom ? formatDate(v.effectiveFrom) : "On approval"}</TableCell>
                  <TableCell>{v.approvedAt ? formatDateTime(v.approvedAt) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function pct(n: number, d: number) {
  return d ? Math.round((n / d) * 100) : 0;
}

function CoveragePanel() {
  const scope = useCurriculumScope();
  const coverage = useCoverage(scope.workspaceId);
  const catalog = useCatalog();
  const t = taxonomyLookup(catalog.data);
  if (coverage.isPending || catalog.isPending) return <TableSkeleton rows={5} />;
  if (coverage.isError) return <ErrorState error={coverage.error} onRetry={() => coverage.refetch()} title="Could not load coverage" />;
  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => catalog.refetch()} title="Could not load curricula" />;
  if (coverage.data.coverage.length === 0) {
    return <EmptyState illustration={<Mascot pose="peek" size={96} />} title="No coverage yet" description="Select a curriculum on the Overview tab to start tracking coverage." />;
  }
  return (
    <div className="grid gap-5">
      <Alert variant="info" title="How coverage is counted">
        Only distinct active objectives with an aligned or partially aligned package count. An objective is fully covered when it has the minimum number of
        approved lessons, practice and assessments with full alignment, so a single question never makes an objective covered.
      </Alert>
      {coverage.data.coverage.map((snap) => {
        const cw = catalog.data.curricula.find((c) => c.id === snap.curriculumWorkspaceId);
        return (
          <Card key={snap.curriculumWorkspaceId}>
            <CardHeader className="flex-row items-start justify-between gap-3">
              <div className="grid gap-1">
                <CardTitle>{cw ? t.curriculum(cw) : snap.curriculumWorkspaceId}</CardTitle>
                <CardDescription>Computed {formatDateTime(snap.computedAt)}</CardDescription>
              </div>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Programme</TableHead>
                  <TableHead className="text-right">Active</TableHead>
                  <TableHead className="text-right">No content</TableHead>
                  <TableHead className="text-right">Lessons</TableHead>
                  <TableHead className="text-right">Practice</TableHead>
                  <TableHead className="text-right">Assessments</TableHead>
                  <TableHead className="text-right">Approved or published</TableHead>
                  <TableHead>Fully covered</TableHead>
                  <TableHead className="text-right">Affected by changes</TableHead>
                  <TableHead className="text-right">Needs review</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snap.rows.map((r) => {
                  const p = pct(r.fullyCovered, r.activeObjectives);
                  return (
                    <TableRow key={`${r.levelId}|${r.trackId}`}>
                      <TableCell className="whitespace-nowrap font-bold">
                        {t.level(r.levelId)} · {t.track(r.trackId)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.activeObjectives}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.withoutContent}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.withLessons}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.withPractice}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.withAssessments}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.withApprovedOrPublished}</TableCell>
                      <TableCell>
                        <div className="flex min-w-32 items-center gap-2">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`${p}% fully covered`}>
                            <div className="h-full rounded-full bg-primary" style={{ width: `${p}%` }} />
                          </div>
                          <span className="w-16 text-right text-xs font-bold tabular-nums">
                            {r.fullyCovered} ({p}%)
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.affectedByChanges ? <Badge variant="warning">{r.affectedByChanges}</Badge> : 0}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.requiringReview ? <Badge variant="warning">{r.requiringReview}</Badge> : 0}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        );
      })}
    </div>
  );
}
