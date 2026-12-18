import { useState, type ReactNode } from "react";
import { Link, Outlet, useMatches } from "react-router";
import { Breadcrumbs, Dialog, DialogContent, DialogDescription, DialogTitle, type BreadcrumbItem } from "@learnapy/ui";
import { useOptionalWorkspace } from "../session/session";
import { Header } from "./header";
import { SidebarNav } from "./sidebar";

export interface CrumbContext {
  workspace: ReturnType<typeof useOptionalWorkspace>;
  params: Record<string, string | undefined>;
}

export interface RouteHandle {
  crumb?: (ctx: CrumbContext) => BreadcrumbItem;
}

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
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:border-2 focus:bg-surface focus:px-4 focus:py-2 focus:font-bold focus:shadow-raised"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[280px] lg:block">
        <SidebarNav />
      </aside>
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent side="left" className="p-0 [&>button]:right-2 [&>button]:top-4">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <DialogDescription className="sr-only">Main navigation for Content Studio</DialogDescription>
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </DialogContent>
      </Dialog>
      <div className="lg:pl-[280px]">
        <Header onOpenMenu={() => setMobileOpen(true)} />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] px-4 pb-16 pt-6 focus:outline-none sm:px-6 lg:px-8 lg:pt-8">
          {crumbs.length > 0 ? (
            <Breadcrumbs
              className="mb-5"
              items={crumbs}
              renderLink={(item) => (
                <Link to={item.href} className="truncate rounded-sm hover:text-foreground hover:underline">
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
