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
      <nav aria-label="Settings sections" className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg border-2 bg-sunken/70 p-1">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(
                "inline-flex min-h-10 items-center whitespace-nowrap rounded-md border-2 px-4 text-sm font-extrabold transition-colors duration-[120ms]",
                isActive
                  ? "border-sidebar-accent-border bg-sidebar-accent text-sidebar-accent-foreground"
                  : "border-transparent text-muted-foreground hover:bg-surface hover:text-foreground",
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
