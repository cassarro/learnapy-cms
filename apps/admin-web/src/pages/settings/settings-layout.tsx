import { NavLink, Outlet } from "react-router";
import { cn, PageHeader } from "@learnapy/ui";
import { useCan, useCurrentWorkspace } from "../../session/session";

export function SettingsLayout() {
  const { workspace } = useCurrentWorkspace();
  const canReadMembers = useCan("members.read");
  const canReadAudit = useCan("audit.read");
  const base = `/w/${workspace.id}/settings`;
  const tabs = [
    { to: base, label: "General", end: true, show: true },
    { to: `${base}/members`, label: "Members", end: false, show: canReadMembers },
    { to: `${base}/audit-log`, label: "Audit log", end: false, show: canReadAudit },
  ].filter((t) => t.show);

  return (
    <div className="grid gap-6">
      <PageHeader title="Settings" description={`Manage ${workspace.name}.`} />
      <nav aria-label="Settings sections" className="-mb-px flex gap-1 overflow-x-auto border-b">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(
                "whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                isActive ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
