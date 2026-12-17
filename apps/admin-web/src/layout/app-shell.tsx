import { useState, type ReactNode } from "react";
import { Link, Outlet, useMatches } from "react-router";
import { Breadcrumbs, Dialog, DialogContent, DialogDescription, DialogTitle, type BreadcrumbItem } from "@learnapy/ui";
import { useOptionalWorkspace, type useSession } from "../session/session";
import { Header } from "./header";
import { SidebarNav } from "./sidebar";

export interface CrumbContext {
  workspace: ReturnType<typeof useOptionalWorkspace>;
  params: Record<string, string | undefined>;
}

export interface RouteHandle {
  crumb?: (ctx: CrumbContext) => BreadcrumbItem;
}

export type Session = ReturnType<typeof useSession>;

function useBreadcrumbs(): BreadcrumbItem[] {
  const matches = useMatches();
  const workspace = useOptionalWorkspace();
  return matches.flatMap((m) => {
    const handle = m.handle as RouteHandle | undefined;
    return handle?.crumb ? [handle.crumb({ workspace, params: m.params })] : [];
  });
}

export function AppShell({ children }: { children?: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const crumbs = useBreadcrumbs();

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <SidebarNav />
      </aside>
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent side="left" className="border-0 p-0 [&>button]:text-white">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <DialogDescription className="sr-only">Main navigation for Content Studio</DialogDescription>
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </DialogContent>
      </Dialog>
      <div className="lg:pl-64">
        <Header onOpenMenu={() => setMobileOpen(true)} />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 py-6 focus:outline-none sm:px-6 lg:px-8">
          {crumbs.length > 0 ? (
            <Breadcrumbs
              className="mb-4"
              items={crumbs}
              renderLink={(item) => (
                <Link to={item.href} className="truncate hover:text-foreground hover:underline">
                  {item.label}
                </Link>
              )}
            />
          ) : null}
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  );
}
