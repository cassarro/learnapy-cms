import { Link } from "react-router";
import { ArrowRight, BookOpen, CircleCheck, Clock, KeyRound, LayoutGrid } from "lucide-react";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@learnapy/ui";
import { STUDIO_MODULES } from "@learnapy/domain";
import { Mascot } from "../components/brand";
import { RoleBadges } from "../components/role-badges";
import { ErrorState } from "../components/states";
import { useAuditEvents } from "../hooks/queries";
import { auditActionLabel, formatDate, formatDateTime } from "../lib/format";
import { useCan, useCurrentWorkspace, useSession } from "../session/session";

function CardIcon({ icon: Icon, className }: { icon: typeof KeyRound; className: string }) {
  return (
    <span className={`flex size-10 shrink-0 items-center justify-center rounded-md border-2 ${className}`} aria-hidden="true">
      <Icon className="size-5" strokeWidth={2.2} />
    </span>
  );
}

function RecentActivity({ workspaceId }: { workspaceId: string }) {
  const audit = useAuditEvents(workspaceId, 5);
  const events = audit.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>Latest audit events in this workspace.</CardDescription>
        </div>
        <Link
          to={`/w/${workspaceId}/settings/audit-log`}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm text-sm font-bold text-link hover:underline"
        >
          View all <ArrowRight className="size-4" strokeWidth={2.2} aria-hidden="true" />
        </Link>
      </CardHeader>
      <CardContent>
        {audit.isPending ? (
          <div className="grid gap-2">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : audit.isError ? (
          <ErrorState compact error={audit.error} onRetry={() => audit.refetch()} />
        ) : events.length === 0 ? (
          <div className="flex items-center gap-4 rounded-lg border-2 border-dashed border-border-strong bg-sunken/50 p-4">
            <Mascot pose="peek" size={52} />
            <p className="text-sm text-muted-foreground">No activity has been recorded yet.</p>
          </div>
        ) : (
          <ul className="divide-y-2">
            {events.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="font-bold">{auditActionLabel(e.action)}</span>
                  <span className="text-muted-foreground"> · {e.actor.email ?? e.actor.uid}</span>
                </span>
                <time className="shrink-0 text-xs font-semibold text-muted-foreground" dateTime={e.occurredAt}>
                  {formatDateTime(e.occurredAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function OverviewPage() {
  const me = useSession();
  const { workspace, organisation, roles, permissions } = useCurrentWorkspace();
  const canReadAudit = useCan("audit.read");
  const firstName = (me.user.displayName ?? me.user.email ?? "").split(/[\s@]/)[0];
  const available = STUDIO_MODULES.filter((m) => m.status === "available").length;

  return (
    <div className="grid gap-6">
      <Card tone="grow" className="relative overflow-hidden">
        <div className="flex items-end justify-between gap-6 p-6 sm:p-7">
          <div className="grid min-w-0 gap-2">
            <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-grow-text">{organisation.name}</p>
            <h1 className="text-[clamp(1.75rem,4vw,2.25rem)] font-extrabold leading-tight tracking-[-0.02em]">
              Welcome back{firstName ? `, ${firstName}` : ""}
            </h1>
            {workspace.description ? <p className="max-w-2xl text-base text-muted-foreground">{workspace.description}</p> : null}
            <div className="mt-2">
              <RoleBadges roles={roles} isPlatformAdmin={me.isPlatformAdmin} />
            </div>
          </div>
          <Mascot pose="waving" size={132} className="-mb-7 hidden shrink-0 sm:block" />
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader className="flex-row items-center gap-3">
            <CardIcon icon={KeyRound} className="border-lilac bg-lilac-soft text-lilac-text" />
            <div className="grid gap-0.5">
              <CardTitle>Your access</CardTitle>
              <CardDescription>Roles in {workspace.name}.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-2">
            <p className="text-3xl font-extrabold tabular-nums leading-none">{permissions.length}</p>
            <p className="text-sm text-muted-foreground">
              permission{permissions.length === 1 ? "" : "s"} granted.{" "}
              <Link to={`/w/${workspace.id}/settings`} className="rounded-sm font-bold text-link hover:underline">
                See details
              </Link>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center gap-3">
            <CardIcon icon={LayoutGrid} className="border-sky bg-sky-soft text-sky-text" />
            <div className="grid gap-0.5">
              <CardTitle>Workspace</CardTitle>
              <CardDescription>Configuration summary.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-muted-foreground">Organisation</dt>
              <dd className="truncate font-semibold">{organisation.name}</dd>
              <dt className="text-muted-foreground">Default locale</dt>
              <dd className="font-semibold">{workspace.defaultLocale}</dd>
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <Badge variant={workspace.status === "active" ? "success" : "neutral"}>{workspace.status}</Badge>
              </dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd className="font-semibold">{formatDate(workspace.createdAt)}</dd>
            </dl>
          </CardContent>
        </Card>

        <Card className="md:col-span-2 xl:col-span-1">
          <CardHeader className="flex-row items-center gap-3">
            <CardIcon icon={BookOpen} className="border-gold bg-gold-soft text-gold-text" />
            <div className="grid gap-0.5">
              <CardTitle>Content</CardTitle>
              <CardDescription>Curriculum and content modules.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Official curricula and learning objectives are available in the{" "}
              <Link to={`/w/${workspace.id}/curriculum`} className="rounded-sm font-bold text-link hover:underline">
                Curriculum
              </Link>{" "}
              module. Content authoring arrives in Phase 3; there is no authored content in this workspace yet.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div className="grid gap-1">
              <CardTitle>Module availability</CardTitle>
              <CardDescription>What is available today and what is planned on the roadmap.</CardDescription>
            </div>
            <Badge variant="success" className="shrink-0">
              {available} of {STUDIO_MODULES.length} live
            </Badge>
          </CardHeader>
          <CardContent>
            <ul className="divide-y-2">
              {STUDIO_MODULES.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2.5">
                    {m.status === "available" ? (
                      <CircleCheck className="size-5 shrink-0 text-grow-text" strokeWidth={2.2} aria-hidden="true" />
                    ) : (
                      <Clock className="size-5 shrink-0 text-muted-foreground" strokeWidth={2.2} aria-hidden="true" />
                    )}
                    <span className="truncate font-semibold">{m.label}</span>
                  </span>
                  {m.status === "available" ? <Badge variant="success">Available</Badge> : <Badge variant="neutral">Planned · Phase {m.phase}</Badge>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        {canReadAudit ? <RecentActivity workspaceId={workspace.id} /> : null}
      </div>
    </div>
  );
}
