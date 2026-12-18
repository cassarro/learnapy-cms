import { NavLink } from "react-router";
import { Building2, Clock } from "lucide-react";
import { cn } from "@learnapy/ui";
import { BrandLockup } from "../components/brand";
import { useOptionalWorkspace, useSession } from "../session/session";
import { MODULE_ICONS, visibleModules } from "./nav";

const itemBase =
  "group flex min-h-11 min-w-0 items-center gap-2.5 rounded-md border-2 px-3 py-2 text-[0.9rem] font-extrabold transition-colors duration-[120ms] ease-lnp";
const itemState = ({ isActive }: { isActive: boolean }) =>
  cn(
    itemBase,
    isActive
      ? "border-sidebar-accent-border bg-sidebar-accent text-sidebar-accent-foreground"
      : "border-transparent text-sidebar-foreground hover:bg-sunken hover:text-foreground",
  );

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const me = useSession();
  const workspace = useOptionalWorkspace();
  const modules = workspace ? visibleModules(workspace.permissions) : [];

  return (
    <div className="flex h-full flex-col border-r-2 border-sidebar-border bg-sidebar backdrop-blur-md">
      <div className="flex h-[72px] shrink-0 items-center px-5">
        <BrandLockup />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
        {workspace ? (
          <ul className="grid gap-1">
            {modules.map((m) => {
              const Icon = MODULE_ICONS[m.id] ?? Building2;
              const planned = m.status === "planned";
              return (
                <li key={m.id}>
                  <NavLink to={`/w/${workspace.workspace.id}/${m.path}`} onClick={onNavigate} className={itemState}>
                    <Icon className="size-5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{m.label}</span>
                    {planned ? (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] border-border bg-sunken" title={`Planned · Phase ${m.phase}`}>
                        <Clock className="size-3.5 text-muted-foreground" strokeWidth={2.4} aria-hidden="true" />
                        <span className="sr-only">Planned, available in phase {m.phase}</span>
                      </span>
                    ) : null}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-3 py-2 text-sm text-muted-foreground">Select a workspace to see its modules.</p>
        )}

        {me.isPlatformAdmin ? (
          <div className="mt-5 border-t-2 border-sidebar-border pt-4">
            <p className="px-3 pb-2 text-xs font-extrabold uppercase tracking-[0.06em] text-muted-foreground">Platform</p>
            <NavLink to="/platform/organisations" onClick={onNavigate} className={itemState}>
              <Building2 className="size-5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
              Organisations
            </NavLink>
          </div>
        ) : null}
      </nav>
      <div className="flex items-center gap-2 border-t-2 border-sidebar-border px-5 py-3 text-xs font-bold text-muted-foreground">
        <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
        Phase 1 · Foundation
      </div>
    </div>
  );
}
