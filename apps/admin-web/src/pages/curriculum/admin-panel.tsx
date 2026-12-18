import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleAlert, FileUp, Pause, Play, RefreshCw, RotateCcw, ShieldAlert } from "lucide-react";
import {
  LAYOUT_PROFILES,
  PROGRESS_POLICIES,
  type ChangeSet,
  type CurriculumChange,
  type CurriculumDocument,
  type CurriculumJob,
  type CurriculumSource,
  type ProgressPolicy,
  type ReviewTask,
  type SyncRun,
} from "@learnapy/domain";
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
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@learnapy/ui";
import { useAuth } from "../../auth/auth-context";
import { ErrorState, TableSkeleton } from "../../components/states";
import { ApiError, describeError } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/format";
import { taxonomyLookup, useCatalog, useCurriculumScope } from "./catalog";
import { CHANGE_LABEL, CHANGE_VARIANT, DiffText, SourceRefLine } from "./change-format";
import { Stat } from "./curriculum-shared";

const enc = encodeURIComponent;
type SourceRow = CurriculumSource & { documentCount: number };
type ChangeSetRow = ChangeSet & { documentTitle: string | null; documentUrl?: string | null };

const SOURCE_STATUS_VARIANT: Record<CurriculumSource["status"], "success" | "warning" | "danger" | "neutral"> = {
  healthy: "success",
  degraded: "warning",
  failing: "danger",
  paused: "neutral",
  blocked: "warning",
};
const RUN_STATUS_VARIANT: Record<SyncRun["status"], "success" | "warning" | "danger" | "neutral" | "sky"> = {
  queued: "neutral",
  running: "sky",
  succeeded: "success",
  partial: "warning",
  failed: "danger",
  blocked: "warning",
};
const CHANGE_SET_STATUS: Record<ChangeSet["status"], { label: string; variant: "warning" | "success" | "neutral" | "danger" | "gold" }> = {
  pending_review: { label: "Awaiting review", variant: "warning" },
  auto_applied: { label: "Applied automatically", variant: "neutral" },
  approved: { label: "Approved", variant: "success" },
  rejected: { label: "Rejected", variant: "danger" },
  rolled_back: { label: "Rolled back", variant: "gold" },
};
const POLICY_LABEL: Record<ProgressPolicy, string> = {
  retain: "Keep learner progress",
  retain_and_flag: "Keep progress and flag for re-check",
  migrate: "Migrate progress to the new objective",
  archive: "Archive progress (objective withdrawn)",
};

function useSources() {
  const { api } = useAuth();
  return useQuery({ queryKey: ["curriculum", "admin", "sources"], queryFn: () => api.get<{ sources: SourceRow[] }>("/v1/curriculum/admin/sources") });
}

export function AdminPanel({ tab }: { tab: string }) {
  if (tab === "sources") return <SourcesPanel />;
  if (tab === "sync") return <SyncHistoryPanel />;
  if (tab === "changes") return <ChangesPanel />;
  if (tab === "health") return <HealthPanel />;
  return null;
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

function SourcesPanel() {
  const sources = useSources();
  if (sources.isPending) return <TableSkeleton rows={4} />;
  if (sources.isError) return <ErrorState error={sources.error} onRetry={() => sources.refetch()} title="Could not load sources" />;
  if (sources.data.sources.length === 0) return <EmptyState title="No sources registered" description="Sources are registered from the registry files in packages/curriculum-engine/registry." />;
  return (
    <div className="grid gap-5">
      {sources.data.sources.map((s) => (
        <SourceCard key={s.id} source={s} />
      ))}
    </div>
  );
}

function SourceCard({ source: s }: { source: SourceRow }) {
  const { api } = useAuth();
  const qc = useQueryClient();
  const scope = useCurriculumScope();
  const [showDocs, setShowDocs] = useState(false);
  const invalidate = () => qc.invalidateQueries({ queryKey: ["curriculum"] });
  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put(`/v1/curriculum/admin/sources/${enc(s.id)}`, body),
    onSuccess: () => {
      toast.success("Source updated");
      return invalidate();
    },
    onError: (err) => toast.error(describeError(err)),
  });
  const sync = useMutation({
    mutationFn: () => api.post<{ runId: string }>(`/v1/curriculum/admin/sources/${enc(s.id)}/sync`, {}),
    onSuccess: () => {
      toast.success("Sync queued; results appear in Sync history");
      return invalidate();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError && err.code === "SOURCE_ACCESS_NOT_PERMITTED" ? "Automated sync is blocked for this source. Upload documents manually." : describeError(err));
      return invalidate();
    },
  });
  const blocked = s.access.automated !== "permitted";
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <CardTitle>{s.name}</CardTitle>
          <CardDescription>
            {s.authorityName} · {s.adapter === "manual-upload" ? "Manual uploads" : "HTML index"} ·{" "}
            <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="rounded-sm font-bold text-link hover:underline">
              {new URL(s.sourceUrl).hostname}
            </a>
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant={SOURCE_STATUS_VARIANT[s.status]}>{s.status}</Badge>
          {s.enabled ? null : <Badge variant="neutral">Paused</Badge>}
          <Badge variant="outline">{s.documentCount} documents</Badge>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        {blocked ? (
          <Alert variant="warning" title="Automated access not permitted">
            {s.access.reason}{" "}
            {s.access.evidenceUrl ? (
              <>
                <a href={s.access.evidenceUrl} target="_blank" rel="noopener noreferrer" className="font-bold underline">
                  Terms
                </a>
                .{" "}
              </>
            ) : null}
            Official documents are added by manual upload and go through the same extraction and review pipeline.
          </Alert>
        ) : null}
        {s.licensing.reuse !== "permitted" ? (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Reuse licence: <strong className="text-foreground">{s.licensing.reuse}</strong>. {s.licensing.notes}
            </span>
          </p>
        ) : null}
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Allowed domains</dt>
            <dd className="font-semibold">{s.allowedDomains.join(", ")}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last attempted sync</dt>
            <dd className="font-semibold">{s.lastAttemptedSyncAt ? formatDateTime(s.lastAttemptedSyncAt) : "Never"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last successful sync</dt>
            <dd className="font-semibold">{s.lastSuccessfulSyncAt ? formatDateTime(s.lastSuccessfulSyncAt) : "Never"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Next scheduled</dt>
            <dd className="font-semibold">{blocked || !s.enabled ? "Not scheduled" : s.nextScheduledSyncAt ? formatDateTime(s.nextScheduledSyncAt) : "Manual only"}</dd>
          </div>
        </dl>
        {s.lastError ? (
          <Alert variant="danger" title={`Last error: ${s.lastError.code}`}>
            {s.lastError.message} ({formatDateTime(s.lastError.at)})
          </Alert>
        ) : null}
        {scope.canManageSources ? (
          <div className="flex flex-wrap items-end gap-3">
            <UploadDialog source={s} />
            {s.adapter !== "manual-upload" ? (
              <Button variant="secondary" onClick={() => sync.mutate()} loading={sync.isPending}>
                <RefreshCw aria-hidden="true" /> Sync now
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => update.mutate({ enabled: !s.enabled })} disabled={update.isPending}>
              {s.enabled ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />} {s.enabled ? "Pause" : "Resume"}
            </Button>
            {s.adapter !== "manual-upload" ? (
              <div className="grid gap-1.5">
                <Label htmlFor={`freq-${s.id}`}>Sync frequency</Label>
                <Select id={`freq-${s.id}`} value={s.syncFrequency} onChange={(e) => update.mutate({ syncFrequency: e.target.value })} className="min-h-11 w-40">
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="manual">Manual only</option>
                </Select>
              </div>
            ) : null}
          </div>
        ) : null}
        <div>
          <Button variant="ghost" size="sm" onClick={() => setShowDocs((v) => !v)} aria-expanded={showDocs}>
            {showDocs ? "Hide documents" : "Show documents"}
          </Button>
        </div>
        {showDocs ? <SourceDocuments sourceId={s.id} /> : null}
      </CardContent>
    </Card>
  );
}

function SourceDocuments({ sourceId }: { sourceId: string }) {
  const { api } = useAuth();
  const catalog = useCatalog();
  const t = taxonomyLookup(catalog.data);
  const docs = useQuery({
    queryKey: ["curriculum", "admin", "documents", sourceId],
    queryFn: () => api.get<{ documents: CurriculumDocument[] }>(`/v1/curriculum/admin/sources/${enc(sourceId)}/documents`),
  });
  if (docs.isPending) return <TableSkeleton rows={3} />;
  if (docs.isError) return <ErrorState compact error={docs.error} onRetry={() => docs.refetch()} />;
  if (docs.data.documents.length === 0) return <p className="text-sm text-muted-foreground">No documents yet.</p>;
  return (
    <div className="rounded-lg border-2 border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Document</TableHead>
            <TableHead>Classified as</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Last checked</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {docs.data.documents.map((d) => (
            <TableRow key={d.id}>
              <TableCell>
                <a href={d.url} target="_blank" rel="noopener noreferrer" className="rounded-sm font-bold text-link hover:underline">
                  {d.title}
                </a>
                <span className="block text-xs text-muted-foreground">{d.format.toUpperCase()}</span>
              </TableCell>
              <TableCell className="text-sm">
                {d.classification.unresolved.length ? (
                  <Badge variant="warning">Unresolved: {d.classification.unresolved.join(", ")}</Badge>
                ) : (
                  `${d.classification.levelId ? t.level(d.classification.levelId) : "?"} · ${t.track(d.classification.trackId)}`
                )}
              </TableCell>
              <TableCell>
                <Badge variant={d.status === "active" ? "success" : "warning"}>{d.status}</Badge>
                {d.duplicateOfDocumentId ? <span className="block text-xs text-muted-foreground">Duplicate of another document</span> : null}
              </TableCell>
              <TableCell className="text-sm">{d.lastCheckedAt ? formatDateTime(d.lastCheckedAt) : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const UPLOAD_ACCEPT = ".pdf,.html,.htm,.txt,application/pdf,text/html,text/plain";

function UploadDialog({ source }: { source: SourceRow }) {
  const { api } = useAuth();
  const qc = useQueryClient();
  const catalog = useCatalog();
  const t = taxonomyLookup(catalog.data);
  const curricula = (catalog.data?.curricula ?? []).filter((c) => c.frameworkId === source.frameworkId);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({ url: "", title: "", cw: "", level: "", track: "", profile: "", academicYear: "", language: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const cw = curricula.find((c) => c.id === form.cw);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const upload = useMutation({
    mutationFn: () => {
      const q = new URLSearchParams({
        url: form.url.trim(),
        title: form.title.trim(),
        curriculumWorkspaceId: form.cw,
        levelId: form.level,
        layoutProfile: form.profile,
        language: form.language || cw?.language || "en",
        ...(form.track ? { trackId: form.track } : {}),
        ...(form.academicYear ? { academicYear: form.academicYear } : {}),
      });
      const type = file!.type || (file!.name.endsWith(".txt") ? "text/plain" : file!.name.match(/\.html?$/) ? "text/html" : "application/pdf");
      return api.post<{ outcome: string; documentId: string }>(`/v1/curriculum/admin/sources/${enc(source.id)}/uploads?${q}`, new Blob([file!], { type }));
    },
    onSuccess: (out) => {
      const messages: Record<string, string> = {
        new: "Uploaded. Extraction is running; a change set will appear under Changes for review.",
        changed: "New version uploaded. Detected changes will appear under Changes for review.",
        unchanged: "This exact file was already imported; nothing to do.",
        duplicate: "Identical to another document already imported; not imported again.",
        unsupported: "This file type cannot be extracted.",
      };
      toast.success(messages[out.outcome] ?? `Upload recorded (${out.outcome})`);
      setOpen(false);
      setFile(null);
      return qc.invalidateQueries({ queryKey: ["curriculum"] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.details.length) setErrors(Object.fromEntries(err.details.map((d) => [d.path.replace(/^query\./, ""), d.message])));
      toast.error(describeError(err));
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!file) next["file"] = "Choose the official document";
    if (!/^https?:\/\//.test(form.url.trim())) next["url"] = "Enter the official URL of the document";
    else if (!source.allowedDomains.includes(new URL(form.url.trim()).hostname)) next["url"] = `The URL must be on ${source.allowedDomains.join(" or ")}`;
    if (form.title.trim().length < 2) next["title"] = "Enter a descriptive title";
    if (!form.cw) next["curriculumWorkspaceId"] = "Choose the curriculum";
    if (!form.level) next["levelId"] = "Choose the level";
    if (!form.profile) next["layoutProfile"] = "Choose how the document is laid out";
    setErrors(next);
    if (Object.keys(next).length === 0) upload.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>
        <FileUp aria-hidden="true" /> Upload official document
      </Button>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload an official document</DialogTitle>
          <DialogDescription>
            The file is stored as an immutable snapshot, extracted locally without AI, and compared with the current approved version. Nothing changes in the
            curriculum until a reviewer approves the detected changes.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
          <Field id="up-file" label="Document (PDF, HTML or text)" error={errors["file"]} className="sm:col-span-2">
            {(aria) => <Input {...aria} type="file" accept={UPLOAD_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="py-2.5" />}
          </Field>
          <Field id="up-url" label="Official URL" hint={`Where the document is published (${source.allowedDomains.join(", ")})`} error={errors["url"]} className="sm:col-span-2">
            {(aria) => <Input {...aria} type="url" value={form.url} onChange={set("url")} placeholder="https://" />}
          </Field>
          <Field id="up-title" label="Title" error={errors["title"]} className="sm:col-span-2">
            {(aria) => <Input {...aria} value={form.title} onChange={set("title")} />}
          </Field>
          <Field id="up-cw" label="Curriculum" error={errors["curriculumWorkspaceId"]}>
            {(aria) => (
              <Select {...aria} value={form.cw} onChange={(e) => setForm((f) => ({ ...f, cw: e.target.value, level: "", track: "" }))}>
                <option value="">Choose…</option>
                {curricula.map((c) => (
                  <option key={c.id} value={c.id}>
                    {t.curriculum(c)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id="up-level" label="Level" error={errors["levelId"]}>
            {(aria) => (
              <Select {...aria} value={form.level} onChange={set("level")} disabled={!cw}>
                <option value="">Choose…</option>
                {(cw?.levelIds ?? []).map((l) => (
                  <option key={l} value={l}>
                    {t.level(l)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id="up-track" label="Track" hint="Leave empty if the document covers the whole level" error={errors["trackId"]}>
            {(aria) => (
              <Select {...aria} value={form.track} onChange={set("track")} disabled={!cw}>
                <option value="">Whole level (no track)</option>
                {(cw?.trackIds ?? []).map((tr) => (
                  <option key={tr} value={tr}>
                    {t.track(tr)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id="up-profile" label="Layout profile" error={errors["layoutProfile"]}>
            {(aria) => (
              <Select {...aria} value={form.profile} onChange={set("profile")}>
                <option value="">Choose…</option>
                {LAYOUT_PROFILES.map((p) => (
                  <option key={p} value={p}>
                    {p.replace(/-/g, " ")}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id="up-year" label="Academic year (optional)" error={errors["academicYear"]}>
            {(aria) => <Input {...aria} value={form.academicYear} onChange={set("academicYear")} placeholder="2025/26" />}
          </Field>
          <Field id="up-lang" label="Language" hint={cw ? `Default: ${cw.language}` : undefined} error={errors["language"]}>
            {(aria) => <Input {...aria} value={form.language} onChange={set("language")} placeholder={cw?.language ?? "en"} />}
          </Field>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={upload.isPending}>
              Upload and extract
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Sync history
// ---------------------------------------------------------------------------

function SyncHistoryPanel() {
  const { api } = useAuth();
  const sources = useSources();
  const [picked, setPicked] = useState<string>("");
  const sourceId = picked || sources.data?.sources[0]?.id || "";
  const runs = useQuery({
    queryKey: ["curriculum", "admin", "runs", sourceId],
    queryFn: () => api.get<{ runs: SyncRun[] }>(`/v1/curriculum/admin/sources/${enc(sourceId)}/sync-runs`),
    enabled: Boolean(sourceId),
  });
  if (sources.isPending) return <TableSkeleton />;
  if (sources.isError) return <ErrorState error={sources.error} onRetry={() => sources.refetch()} />;
  return (
    <div className="grid gap-5">
      <div className="grid gap-1.5 sm:max-w-md">
        <Label htmlFor="sync-source">Source</Label>
        <Select id="sync-source" value={sourceId} onChange={(e) => setPicked(e.target.value)}>
          {sources.data.sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Sync and upload runs</CardTitle>
          <CardDescription>Every scheduled sync, manual sync request and upload is recorded, including refused and failed attempts.</CardDescription>
        </CardHeader>
        {runs.isPending ? (
          <TableSkeleton />
        ) : runs.isError ? (
          <CardContent>
            <ErrorState compact error={runs.error} onRetry={() => runs.refetch()} />
          </CardContent>
        ) : runs.data.runs.length === 0 ? (
          <CardContent>
            <EmptyState title="No runs yet" description="Upload a document or trigger a sync to create the first run." />
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Started</TableHead>
                <TableHead>Trigger</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Documents</TableHead>
                <TableHead className="text-right">New</TableHead>
                <TableHead className="text-right">Changed</TableHead>
                <TableHead className="text-right">Unchanged</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.data.runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-sm">{formatDateTime(r.createdAt)}</TableCell>
                  <TableCell className="capitalize">{r.trigger}</TableCell>
                  <TableCell>
                    <Badge variant={RUN_STATUS_VARIANT[r.status]}>{r.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.stats.documentsDiscovered}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.stats.documentsNew}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.stats.documentsChanged}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.stats.documentsUnchanged}</TableCell>
                  <TableCell className="max-w-md text-sm">
                    {r.errors.length ? (
                      <ul className="grid gap-1">
                        {r.errors.slice(0, 3).map((e, i) => (
                          <li key={i}>
                            <span className="font-mono text-xs font-bold">{e.code}</span> <span className="text-muted-foreground">{e.message}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detected changes
// ---------------------------------------------------------------------------

function ChangesPanel() {
  const [params] = useSearchParams();
  const id = params.get("changeSet");
  return id ? <ChangeSetDetail id={id} /> : <ChangeSetList />;
}

function ChangeSetList() {
  const { api } = useAuth();
  const catalog = useCatalog();
  const t = taxonomyLookup(catalog.data);
  const [status, setStatus] = useState("pending_review");
  const sets = useQuery({
    queryKey: ["curriculum", "admin", "change-sets", status],
    queryFn: () => api.get<{ changeSets: ChangeSetRow[] }>(`/v1/curriculum/admin/change-sets${status ? `?status=${status}` : ""}`),
  });
  return (
    <div className="grid gap-5">
      <div className="grid gap-1.5 sm:max-w-xs">
        <Label htmlFor="cs-status">Show</Label>
        <Select id="cs-status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="pending_review">Awaiting review</option>
          <option value="approved">Approved</option>
          <option value="auto_applied">Applied automatically</option>
          <option value="rejected">Rejected</option>
          <option value="rolled_back">Rolled back</option>
          <option value="">All</option>
        </Select>
      </div>
      <Card>
        {sets.isPending ? (
          <TableSkeleton />
        ) : sets.isError ? (
          <CardContent className="pt-5">
            <ErrorState compact error={sets.error} onRetry={() => sets.refetch()} />
          </CardContent>
        ) : sets.data.changeSets.length === 0 ? (
          <CardContent className="pt-5">
            <EmptyState title={status === "pending_review" ? "Nothing to review" : "No change sets"} description="Material changes detected in uploaded or synced documents appear here for review." />
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Programme</TableHead>
                <TableHead>Detected changes</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Detected</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sets.data.changeSets.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <Link to={`?changeSet=${enc(s.id)}`} className="rounded-sm font-bold text-link hover:underline">
                      {s.documentTitle ?? s.id}
                    </Link>
                    {s.baseVersionId ? null : <span className="block text-xs text-muted-foreground">First import</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {t.level(s.levelId)} · {t.track(s.trackId)}
                  </TableCell>
                  <TableCell>
                    <SummaryBadges summary={s.summary} />
                  </TableCell>
                  <TableCell>
                    <Badge variant={CHANGE_SET_STATUS[s.status].variant}>{CHANGE_SET_STATUS[s.status].label}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{formatDateTime(s.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function SummaryBadges({ summary }: { summary: Record<string, number> }) {
  const entries = Object.entries(summary).filter(([k, n]) => n > 0 && k !== "unchanged" && k in CHANGE_LABEL) as [keyof typeof CHANGE_LABEL, number][];
  if (!entries.length) return <span className="text-sm text-muted-foreground">No material changes</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {entries.map(([k, n]) => (
        <Badge key={k} variant={CHANGE_VARIANT[k]}>
          {n} {CHANGE_LABEL[k].toLowerCase()}
        </Badge>
      ))}
    </span>
  );
}

type Decision = { decision: "accepted" | "rejected"; progressPolicy?: ProgressPolicy };

function ChangeSetDetail({ id }: { id: string }) {
  const { api } = useAuth();
  const qc = useQueryClient();
  const scope = useCurriculumScope();
  const catalog = useCatalog();
  const t = taxonomyLookup(catalog.data);
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [reason, setReason] = useState("");
  const detail = useQuery({
    queryKey: ["curriculum", "admin", "change-set", id],
    queryFn: () => api.get<{ changeSet: ChangeSetRow; changes: CurriculumChange[] }>(`/v1/curriculum/admin/change-sets/${enc(id)}`),
  });
  const done = (msg: string) => () => {
    toast.success(msg);
    return qc.invalidateQueries({ queryKey: ["curriculum"] });
  };
  const approve = useMutation({
    mutationFn: () =>
      api.post(`/v1/curriculum/admin/change-sets/${enc(id)}/approve`, {
        ...(effectiveFrom ? { effectiveFrom: new Date(`${effectiveFrom}T00:00:00Z`).toISOString() } : {}),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        ...(Object.keys(decisions).length ? { decisions } : {}),
      }),
    onSuccess: done(effectiveFrom ? "Approved; it becomes current on the effective date" : "Approved and applied"),
    onError: (err) => toast.error(describeError(err)),
  });
  const reject = useMutation({
    mutationFn: () => api.post(`/v1/curriculum/admin/change-sets/${enc(id)}/reject`, { reason: reason.trim() }),
    onSuccess: done("Change set rejected; the current version is unchanged"),
    onError: (err) => toast.error(describeError(err)),
  });
  const rollback = useMutation({
    mutationFn: () => api.post(`/v1/curriculum/admin/change-sets/${enc(id)}/rollback`, { reason: reason.trim() }),
    onSuccess: done("Rolled back to the previous version"),
    onError: (err) => toast.error(describeError(err)),
  });

  if (detail.isPending) return <TableSkeleton rows={6} />;
  if (detail.isError) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} title="Could not load this change set" />;
  const { changeSet: cs, changes } = detail.data;
  const visible = changes.filter((c) => showUnchanged || c.type !== "unchanged");
  const unresolved = changes.filter((c) => c.type === "unresolved");
  const undecided = unresolved.filter((c) => !decisions[String(c.index)]);
  const pending = cs.status === "pending_review";
  const canRollback = cs.status === "approved" || cs.status === "auto_applied";

  return (
    <div className="grid gap-5">
      <Link to="?" className="inline-flex w-fit items-center gap-1.5 rounded-sm text-sm font-bold text-link hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> All change sets
      </Link>
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <CardTitle>{cs.documentTitle ?? cs.id}</CardTitle>
            <CardDescription>
              {t.level(cs.levelId)} · {t.track(cs.trackId)} · detected {formatDateTime(cs.createdAt)}
              {cs.documentUrl ? (
                <>
                  {" · "}
                  <SourceRefLine sourceRef={{ url: cs.documentUrl, page: null, section: null }} title="official document" />
                </>
              ) : null}
            </CardDescription>
          </div>
          <Badge variant={CHANGE_SET_STATUS[cs.status].variant}>{CHANGE_SET_STATUS[cs.status].label}</Badge>
        </CardHeader>
        <CardContent className="grid gap-4">
          <SummaryBadges summary={cs.summary} />
          {cs.baseVersionId ? (
            <p className="text-sm text-muted-foreground">Compared with the current approved version. Matching is deterministic: same code and wording first, then exact wording, then close wording.</p>
          ) : (
            <p className="text-sm text-muted-foreground">First import for this programme: every objective is new.</p>
          )}
          {cs.decidedAt ? (
            <p className="text-sm">
              Decided {formatDateTime(cs.decidedAt)}
              {cs.decisionReason ? ` — “${cs.decisionReason}”` : ""}
              {cs.effectiveFrom ? ` · effective ${formatDate(cs.effectiveFrom)}` : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">Changes</h2>
        <Button variant="ghost" size="sm" onClick={() => setShowUnchanged((v) => !v)} aria-pressed={showUnchanged}>
          {showUnchanged ? "Hide unchanged" : `Show unchanged (${changes.filter((c) => c.type === "unchanged").length})`}
        </Button>
      </div>
      <ol className="grid gap-4">
        {visible.map((c) => (
          <ChangeCard
            key={c.index}
            change={c}
            t={t}
            decision={decisions[String(c.index)]}
            editable={pending && scope.canReview && c.type === "unresolved"}
            onDecide={(d) => setDecisions((prev) => ({ ...prev, [String(c.index)]: d }))}
          />
        ))}
      </ol>

      {scope.canReview && (pending || canRollback) ? (
        <Card>
          <CardHeader>
            <CardTitle>{pending ? "Review decision" : "Roll back"}</CardTitle>
            <CardDescription>
              {pending
                ? "Approving promotes the new revisions; earlier revisions are kept and affected content is flagged for review. Nothing is regenerated automatically."
                : "Restores the previous version. Revisions created by this change set are marked rolled back, not deleted."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            {pending ? (
              <Field id="cs-effective" label="Effective from (optional)" hint="Leave empty to make it current on approval">
                {(aria) => <Input {...aria} type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />}
              </Field>
            ) : null}
            <Field id="cs-reason" label={pending ? "Note (required to reject)" : "Reason (required)"} className={pending ? undefined : "md:col-span-2"}>
              {(aria) => <Textarea {...aria} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}
            </Field>
            {pending && undecided.length ? (
              <Alert variant="warning" title={`${undecided.length} unresolved change${undecided.length === 1 ? "" : "s"} need a decision`} className="md:col-span-2">
                Accept or reject each unresolved change above before approving.
              </Alert>
            ) : null}
            <div className="flex flex-wrap gap-3 md:col-span-2">
              {pending ? (
                <>
                  <Button onClick={() => approve.mutate()} loading={approve.isPending} disabled={undecided.length > 0}>
                    Approve changes
                  </Button>
                  <Button variant="secondary" onClick={() => reject.mutate()} loading={reject.isPending} disabled={reason.trim().length < 3}>
                    Reject
                  </Button>
                </>
              ) : (
                <Button variant="secondary" onClick={() => rollback.mutate()} loading={rollback.isPending} disabled={reason.trim().length < 3}>
                  <RotateCcw aria-hidden="true" /> Roll back
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function ChangeCard({
  change: c,
  t,
  decision,
  editable,
  onDecide,
}: {
  change: CurriculumChange;
  t: ReturnType<typeof taxonomyLookup>;
  decision: Decision | undefined;
  editable: boolean;
  onDecide: (d: Decision) => void;
}) {
  const before = c.before;
  const after = c.after;
  const side = (snap: NonNullable<CurriculumChange["before"]>, which: "before" | "after", label: string) => (
    <section aria-label={label} className="grid content-start gap-2 rounded-md border-2 border-border bg-surface p-3">
      <p className="text-xs font-extrabold uppercase tracking-[0.05em] text-muted-foreground">{label}</p>
      <p className="text-sm font-bold">
        {snap.officialCode ? <span className="font-mono">{snap.officialCode}</span> : "No code"}
        {snap.strand.code || snap.strand.title ? <span className="font-semibold text-muted-foreground"> · {[snap.strand.code, snap.strand.title].filter(Boolean).join(" · ")}</span> : null}
      </p>
      {before && after ? <DiffText before={before.officialWording} after={after.officialWording} side={which} /> : <p className="leading-relaxed">{snap.officialWording}</p>}
      <p className="text-xs text-muted-foreground">
        {snap.levelId ? t.level(snap.levelId) : ""} · {t.track(snap.trackId)} · <SourceRefLine sourceRef={snap.sourceRef} />
        {snap.confidence !== null && snap.confidence < 0.6 ? <span className="font-bold text-danger-text"> · extraction confidence {Math.round(snap.confidence * 100)}%</span> : null}
      </p>
    </section>
  );
  return (
    <li className="grid gap-3 rounded-lg border-2 border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={CHANGE_VARIANT[c.type]}>{CHANGE_LABEL[c.type]}</Badge>
        {c.similarity !== null && c.type !== "unchanged" ? <span className="text-xs font-bold text-muted-foreground">similarity {Math.round(c.similarity * 100)}%</span> : null}
        {c.decision !== "pending" ? <Badge variant={c.decision === "accepted" ? "success" : "neutral"}>{c.decision}</Badge> : null}
        {c.linkedChange ? <Badge variant="accent">Linked to another programme</Badge> : null}
      </div>
      <p className="text-sm">
        <span className="font-bold">Why: </span>
        {c.explanation}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {before ? side(before, "before", "Current version") : <div className="grid place-items-center rounded-md border-2 border-dashed border-border-strong p-3 text-sm text-muted-foreground">Not in current version</div>}
        {after ? side(after, "after", "New document") : <div className="grid place-items-center rounded-md border-2 border-dashed border-border-strong p-3 text-sm text-muted-foreground">Not in new document</div>}
      </div>
      {c.progressPolicy ? <p className="text-xs text-muted-foreground">Learner progress: {POLICY_LABEL[c.progressPolicy]}</p> : null}
      {editable ? (
        <fieldset className="flex flex-wrap items-end gap-3 rounded-md border-2 border-warning bg-warning-soft/40 p-3">
          <legend className="px-1 text-sm font-extrabold">Decision</legend>
          <Button size="sm" variant={decision?.decision === "accepted" ? "default" : "secondary"} aria-pressed={decision?.decision === "accepted"} onClick={() => onDecide({ ...decision, decision: "accepted" })}>
            Accept
          </Button>
          <Button size="sm" variant={decision?.decision === "rejected" ? "default" : "secondary"} aria-pressed={decision?.decision === "rejected"} onClick={() => onDecide({ ...decision, decision: "rejected" })}>
            Reject
          </Button>
          <div className="grid gap-1">
            <Label htmlFor={`policy-${c.index}`}>Learner progress</Label>
            <Select
              id={`policy-${c.index}`}
              className="min-h-10 w-72"
              value={decision?.progressPolicy ?? c.progressPolicy ?? "retain"}
              onChange={(e) => onDecide({ decision: decision?.decision ?? "accepted", progressPolicy: e.target.value as ProgressPolicy })}
            >
              {PROGRESS_POLICIES.map((p) => (
                <option key={p} value={p}>
                  {POLICY_LABEL[p]}
                </option>
              ))}
            </Select>
          </div>
        </fieldset>
      ) : null}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

interface HealthResponse {
  sources: { id: string; name: string; status: CurriculumSource["status"]; enabled: boolean; access: string; lastAttemptedSyncAt: string | null; lastSuccessfulSyncAt: string | null; nextScheduledSyncAt: string | null; lastError: CurriculumSource["lastError"] }[];
  jobs: Record<CurriculumJob["status"], number>;
  failedExtractions: number;
  openReviewTasks: number;
  pendingChangeSets: number;
  usageToday: { extractions: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number };
}

function HealthPanel() {
  const { api } = useAuth();
  const qc = useQueryClient();
  const scope = useCurriculumScope();
  const health = useQuery({ queryKey: ["curriculum", "admin", "health"], queryFn: () => api.get<HealthResponse>("/v1/curriculum/admin/health"), refetchInterval: 15_000 });
  const stuck = useQuery({
    queryKey: ["curriculum", "admin", "jobs", "attention"],
    queryFn: async () => {
      const [dead, failed] = await Promise.all([api.get<{ jobs: CurriculumJob[] }>("/v1/curriculum/admin/jobs?status=dead"), api.get<{ jobs: CurriculumJob[] }>("/v1/curriculum/admin/jobs?status=failed")]);
      return [...dead.jobs, ...failed.jobs];
    },
  });
  const tasks = useQuery({ queryKey: ["curriculum", "admin", "tasks"], queryFn: () => api.get<{ tasks: ReviewTask[] }>("/v1/curriculum/admin/review-tasks") });
  const retry = useMutation({
    mutationFn: (jobId: string) => api.post(`/v1/curriculum/admin/jobs/${enc(jobId)}/retry`, {}),
    onSuccess: () => {
      toast.success("Job re-queued");
      return qc.invalidateQueries({ queryKey: ["curriculum", "admin"] });
    },
    onError: (err) => toast.error(describeError(err)),
  });
  const dismiss = useMutation({
    mutationFn: (taskId: string) => api.post(`/v1/curriculum/admin/review-tasks/${enc(taskId)}/dismiss`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["curriculum", "admin"] }),
    onError: (err) => toast.error(describeError(err)),
  });

  if (health.isPending) return <TableSkeleton rows={4} />;
  if (health.isError) return <ErrorState error={health.error} onRetry={() => health.refetch()} title="Could not load source health" />;
  const h = health.data;
  return (
    <div className="grid gap-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Changes awaiting review" value={h.pendingChangeSets} />
        <Stat label="Open review tasks" value={h.openReviewTasks} />
        <Stat label="Failed extractions" value={h.failedExtractions} />
        <Stat label="Jobs needing attention" value={(h.jobs.dead ?? 0) + (h.jobs.failed ?? 0)} hint={`${h.jobs.queued ?? 0} queued · ${h.jobs.running ?? 0} running`} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Sources</CardTitle>
          <CardDescription>A source outage is never treated as a curriculum withdrawal; objectives stay as they are until a reviewer approves a change.</CardDescription>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Automated access</TableHead>
              <TableHead>Last success</TableHead>
              <TableHead>Last error</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {h.sources.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="font-bold">{s.name}</TableCell>
                <TableCell>
                  <Badge variant={SOURCE_STATUS_VARIANT[s.status]}>{s.status}</Badge>
                </TableCell>
                <TableCell className="text-sm">{s.access.replace("_", " ")}</TableCell>
                <TableCell className="text-sm">{s.lastSuccessfulSyncAt ? formatDateTime(s.lastSuccessfulSyncAt) : "—"}</TableCell>
                <TableCell className="text-sm">{s.lastError ? `${s.lastError.code}: ${s.lastError.message}` : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Open review tasks</CardTitle>
            <CardDescription>Failed extractions, unresolved classifications and change sets awaiting review.</CardDescription>
          </CardHeader>
          <CardContent>
            {tasks.isPending ? (
              <TableSkeleton rows={2} />
            ) : tasks.isError ? (
              <ErrorState compact error={tasks.error} onRetry={() => tasks.refetch()} />
            ) : tasks.data.tasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing needs attention.</p>
            ) : (
              <ul className="grid gap-3">
                {tasks.data.tasks.map((task) => (
                  <li key={task.id} className="grid gap-1 rounded-md border-2 border-border p-3 text-sm">
                    <p className="flex items-start gap-2 font-bold">
                      <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-text" aria-hidden="true" />
                      {task.title}
                    </p>
                    <p className="text-muted-foreground">{task.detail}</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {task.refs.changeSetId ? (
                        <Button asChild size="sm" variant="secondary">
                          <Link to={`${scope.basePath}/curriculum/changes?changeSet=${enc(task.refs.changeSetId)}`}>Open change set</Link>
                        </Button>
                      ) : null}
                      {scope.canReview && task.kind !== "change_set_review" ? (
                        <Button size="sm" variant="ghost" onClick={() => dismiss.mutate(task.id)} disabled={dismiss.isPending}>
                          Dismiss
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Background jobs</CardTitle>
            <CardDescription>Jobs retry with exponential backoff; after the last attempt they stop and wait here for a manual retry.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <dl className="grid grid-cols-5 gap-2 text-center text-sm">
              {(["queued", "running", "succeeded", "failed", "dead"] as const).map((k) => (
                <div key={k} className="rounded-md border-2 border-border p-2">
                  <dt className="text-xs font-bold capitalize text-muted-foreground">{k}</dt>
                  <dd className="text-lg font-extrabold tabular-nums">{h.jobs[k] ?? 0}</dd>
                </div>
              ))}
            </dl>
            {stuck.data?.length ? (
              <ul className="grid gap-2">
                {stuck.data.map((j) => (
                  <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border-2 border-border p-3 text-sm">
                    <span className="min-w-0">
                      <span className="font-mono text-xs font-bold">{j.type}</span>
                      <span className="block text-muted-foreground">
                        {j.status} after {j.attempts} attempt{j.attempts === 1 ? "" : "s"}
                        {j.lastError ? `: ${j.lastError}` : ""}
                      </span>
                    </span>
                    {scope.canManageSources ? (
                      <Button size="sm" variant="secondary" onClick={() => retry.mutate(j.id)} disabled={retry.isPending}>
                        <RotateCcw aria-hidden="true" /> Retry
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No failed or stopped jobs.</p>
            )}
            <p className="text-xs text-muted-foreground">
              Extractions today: {h.usageToday.extractions}. The local layout-rules extractor uses no AI provider, so token usage and cost are zero.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
