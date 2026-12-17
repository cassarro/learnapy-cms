import { Link } from "react-router";
import { ArrowRight, CircleCheck, Clock } from "lucide-react";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, Skeleton } from "@learnapy/ui";
import { STUDIO_MODULES } from "@learnapy/domain";
import { RoleBadges } from "../components/role-badges";
import { ErrorState } from "../components/states";
import { useAuditEvents } from "../hooks/queries";
import { auditActionLabel, formatDate, formatDateTime } from "../lib/format";
import { useCan, useCurrentWorkspace, useSession } from "../session/session";

function RecentActivity({ workspaceId }: { workspaceId: string }) {
  const audit = useAuditEvents(workspaceId, 5);
  const events = audit.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div className="grid gap-1">
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>Latest audit events in this workspace.</CardDescription>
        </div>
        <Link to={`/w/${workspaceId}/settings/audit-log`} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          View all <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </CardHeader>
      <CardContent>
        {audit.isPending ? (
          <div className="grid gap-2">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : audit.isError ? (
          <ErrorState error={audit.error} onRetry={() => audit.refetch()} />
        ) : events.length === 0 ? (
          <p className="text-sm text-muted-foreground">No activity has been recorded yet.</p>
        ) : (
          <ul className="divide-y">
            {events.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">{auditActionLabel(e.action)}</span>
                  <span className="text-muted-foreground"> · {e.actor.email ?? e.actor.uid}</span>
                </span>
                <time className="shrink-0 text-xs text-muted-foreground" dateTime={e.occurredAt}>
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

  return (
    <div className="grid gap-6">
      <PageHeader eyebrow={organisation.name} title={`Welcome back${firstName ? `, ${firstName}` : ""}`} description={workspace.description || undefined} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Your access</CardTitle>
            <CardDescription>Roles in {workspace.name}.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <RoleBadges roles={roles} isPlatformAdmin={me.isPlatformAdmin} />
            <p className="text-sm text-muted-foreground">
              {permissions.length} permission{permissions.length === 1 ? "" : "s"} granted.{" "}
              <Link to={`/w/${workspace.id}/settings`} className="font-medium text-primary hover:underline">
                See details
              </Link>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Workspace</CardTitle>
            <CardDescription>Configuration summary.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Organisation</dt>
              <dd className="truncate">{organisation.name}</dd>
              <dt className="text-muted-foreground">Default locale</dt>
              <dd>{workspace.defaultLocale}</dd>
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <Badge variant={workspace.status === "active" ? "success" : "neutral"}>{workspace.status}</Badge>
              </dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{formatDate(workspace.createdAt)}</dd>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Content</CardTitle>
            <CardDescription>Curriculum and content modules.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Curriculum modelling and learning objectives arrive in Phase 2, followed by content authoring in Phase 3. There is no content in
              this workspace yet.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Module availability</CardTitle>
            <CardDescription>What is available today and what is planned on the roadmap.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {STUDIO_MODULES.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    {m.status === "available" ? (
                      <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
                    ) : (
                      <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                    <span className="truncate">{m.label}</span>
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
