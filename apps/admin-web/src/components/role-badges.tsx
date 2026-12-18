import { Badge } from "@learnapy/ui";
import { ROLE_LABELS, type Role } from "@learnapy/domain";

export function RoleBadges({ roles, isPlatformAdmin = false }: { roles: readonly Role[]; isPlatformAdmin?: boolean }) {
  if (!isPlatformAdmin && roles.length === 0) return <span className="text-sm text-muted-foreground">No roles</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {isPlatformAdmin ? <Badge variant="accent">{ROLE_LABELS.platform_admin}</Badge> : null}
      {roles.map((r) => (
        <Badge key={r}>{ROLE_LABELS[r]}</Badge>
      ))}
    </div>
  );
}
