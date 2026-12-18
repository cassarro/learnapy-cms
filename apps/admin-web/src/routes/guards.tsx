import { useEffect } from "react";
import { Navigate, Outlet, useLocation, useParams } from "react-router";
import { EmptyState } from "@learnapy/ui";
import { useAuth } from "../auth/auth-context";
import { Mascot } from "../components/brand";
import { FullPageSpinner, ErrorState } from "../components/states";
import { ApiError } from "../lib/api";
import { AppShell } from "../layout/app-shell";
import { NoAccessPage, VerifyEmailPage } from "../pages/access-pages";
import { lastWorkspace, rememberWorkspace, SessionProvider, useMeQuery, useSession, WorkspaceProvider } from "../session/session";

/** Redirects unauthenticated visitors to sign-in, preserving the intended destination. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageSpinner />;
  if (status === "signed-out") {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/sign-in?redirect=${redirect}`} replace />;
  }
  return <Outlet />;
}

/** Loads the CMS session (/v1/me). The API decides access; this only renders the outcome. */
export function SessionGate() {
  const me = useMeQuery();
  if (me.isPending) return <FullPageSpinner label="Checking your access" />;
  if (me.isError) {
    const err = me.error;
    if (err instanceof ApiError && err.code === "NO_ACCESS") return <NoAccessPage />;
    if (err instanceof ApiError && err.code === "EMAIL_NOT_VERIFIED") return <VerifyEmailPage />;
    return (
      <div className="mx-auto max-w-lg p-6 pt-24">
        <ErrorState error={err} onRetry={() => me.refetch()} title="Could not load your session" />
      </div>
    );
  }
  return (
    <SessionProvider me={me.data}>
      <Outlet />
    </SessionProvider>
  );
}

export function HomeRedirect() {
  const me = useSession();
  const remembered = lastWorkspace();
  const target = me.workspaces.find((w) => w.workspace.id === remembered) ?? me.workspaces[0];
  if (target) return <Navigate to={`/w/${target.workspace.id}/overview`} replace />;
  if (me.isPlatformAdmin) return <Navigate to="/platform/organisations" replace />;
  return <NoAccessPage />;
}

export function WorkspaceRoute() {
  const me = useSession();
  const { workspaceId } = useParams();
  const access = me.workspaces.find((w) => w.workspace.id === workspaceId) ?? null;

  useEffect(() => {
    if (access) rememberWorkspace(access.workspace.id);
  }, [access]);

  if (!access) {
    return (
      <AppShell>
        <EmptyState
          illustration={<Mascot pose="worried" size={120} />}
          title="Workspace unavailable"
          description="This workspace does not exist or you have not been granted access to it. Choose another workspace from the selector above."
        />
      </AppShell>
    );
  }
  return (
    <WorkspaceProvider value={access}>
      <AppShell />
    </WorkspaceProvider>
  );
}

export function PlatformRoute() {
  const me = useSession();
  const remembered = me.workspaces.find((w) => w.workspace.id === lastWorkspace()) ?? null;
  return (
    <WorkspaceProvider value={remembered}>
      {me.isPlatformAdmin ? (
        <AppShell />
      ) : (
        <AppShell>
          <EmptyState
            illustration={<Mascot pose="worried" size={120} />}
            title="Platform administrators only" description="You do not have permission to manage organisations." />
        </AppShell>
      )}
    </WorkspaceProvider>
  );
}
