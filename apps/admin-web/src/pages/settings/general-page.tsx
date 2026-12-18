import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@learnapy/ui";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@learnapy/domain";
import { formatDateTime } from "../../lib/format";
import { useCurrentWorkspace, useSession } from "../../session/session";

export function GeneralSettingsPage() {
  const me = useSession();
  const { workspace, organisation, roles, permissions } = useCurrentWorkspace();

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Workspace details</CardTitle>
          <CardDescription>Workspace details are read-only for now; contact a platform administrator to change them.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3 text-sm [&_dd]:font-semibold">
            <dt className="text-muted-foreground">Name</dt>
            <dd>{workspace.name}</dd>
            <dt className="text-muted-foreground">Slug</dt>
            <dd className="font-mono text-xs">{workspace.slug}</dd>
            <dt className="text-muted-foreground">Organisation</dt>
            <dd>{organisation.name}</dd>
            <dt className="text-muted-foreground">Default locale</dt>
            <dd>{workspace.defaultLocale}</dd>
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge variant={workspace.status === "active" ? "success" : "neutral"}>{workspace.status}</Badge>
            </dd>
            <dt className="text-muted-foreground">Created</dt>
            <dd>{formatDateTime(workspace.createdAt)}</dd>
            <dt className="text-muted-foreground">Workspace ID</dt>
            <dd className="font-mono text-xs">{workspace.id}</dd>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your roles and permissions</CardTitle>
          <CardDescription>Permissions are enforced by the Content API on every request.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <ul className="grid gap-3">
            {me.isPlatformAdmin ? (
              <li className="text-sm">
                <Badge variant="accent">{ROLE_LABELS.platform_admin}</Badge>
                <p className="mt-1 text-muted-foreground">{ROLE_DESCRIPTIONS.platform_admin}</p>
              </li>
            ) : null}
            {roles.map((r) => (
              <li key={r} className="text-sm">
                <Badge>{ROLE_LABELS[r]}</Badge>
                <p className="mt-1 text-muted-foreground">{ROLE_DESCRIPTIONS[r]}</p>
              </li>
            ))}
          </ul>
          <div>
            <p className="mb-2 text-xs font-extrabold uppercase tracking-[0.06em] text-muted-foreground">Effective permissions</p>
            <div className="flex flex-wrap gap-1">
              {permissions.map((p) => (
                <Badge key={p} variant="outline" className="font-mono">
                  {p}
                </Badge>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
