import { NavLink } from "react-router";
import { Building2 } from "lucide-react";
import { cn } from "@learnapy/ui";
import { BrandLockup } from "../components/brand";
import { useOptionalWorkspace, useSession } from "../session/session";
import { MODULE_ICONS, visibleModules } from "./nav";

const itemBase = "group flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors";

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const me = useSession();
  const workspace = useOptionalWorkspace();
  const modules = workspace ? visibleModules(workspace.permissions) : [];

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 shrink-0 items-center px-5">
        <BrandLockup inverted />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-2">
        {workspace ? (
          <ul className="grid gap-0.5">
            {modules.map((m) => {
              const Icon = MODULE_ICONS[m.id] ?? Building2;
              const planned = m.status === "planned";
              return (
                <li key={m.id}>
                  <NavLink
                    to={`/w/${workspace.workspace.id}/${m.path}`}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        itemBase,
                        isActive ? "bg-sidebar-active text-sidebar-active-foreground" : "hover:bg-sidebar-active/60 hover:text-white",
                        planned && !isActive && "text-sidebar-muted",
                      )
                    }
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="flex-1 truncate">{m.label}</span>
                    {planned ? (
                      <span className="rounded border border-slate-700 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Planned<span className="sr-only">, available in phase {m.phase}</span>
                      </span>
                    ) : null}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-3 py-2 text-sm text-sidebar-muted">Select a workspace to see its modules.</p>
        )}

        {me.isPlatformAdmin ? (
          <div className="mt-6 border-t border-slate-800 pt-4">
            <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-sidebar-muted">Platform</p>
            <NavLink
              to="/platform/organisations"
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(itemBase, isActive ? "bg-sidebar-active text-sidebar-active-foreground" : "hover:bg-sidebar-active/60 hover:text-white")
              }
            >
              <Building2 className="size-4" aria-hidden="true" />
              Organisations
            </NavLink>
          </div>
        ) : null}
      </nav>
      <div className="border-t border-slate-800 px-5 py-3 text-xs text-sidebar-muted">Phase 1 · Foundation</div>
    </div>
  );
}
