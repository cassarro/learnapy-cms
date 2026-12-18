import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { MeResponse, WorkspaceAccessDto } from "@learnapy/content-contracts";
import type { Permission } from "@learnapy/domain";
import { useAuth } from "../auth/auth-context";

export const meQueryKey = (uid: string | undefined) => ["me", uid] as const;

export function useMeQuery() {
  const { api, user } = useAuth();
  return useQuery({
    queryKey: meQueryKey(user?.uid),
    queryFn: () => api.get<MeResponse>("/v1/me"),
    enabled: Boolean(user),
    retry: (count, err) => count < 2 && (err as { status?: number }).status === 0,
    staleTime: 30_000,
  });
}

const SessionContext = createContext<MeResponse | null>(null);

export function SessionProvider({ me, children }: { me: MeResponse; children: ReactNode }) {
  return <SessionContext.Provider value={me}>{children}</SessionContext.Provider>;
}

export function useSession(): MeResponse {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within SessionProvider");
  return ctx;
}

const WorkspaceContext = createContext<WorkspaceAccessDto | null>(null);
export const WorkspaceProvider = WorkspaceContext.Provider;

export function useCurrentWorkspace(): WorkspaceAccessDto {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useCurrentWorkspace must be used within a workspace route");
  return ctx;
}

export function useOptionalWorkspace(): WorkspaceAccessDto | null {
  return useContext(WorkspaceContext);
}

export function useCan(permission: Permission): boolean {
  const ws = useOptionalWorkspace();
  return Boolean(ws?.permissions.includes(permission));
}

const LAST_WORKSPACE_KEY = "learnapy.cms.lastWorkspace";

export function rememberWorkspace(id: string): void {
  try {
    localStorage.setItem(LAST_WORKSPACE_KEY, id);
  } catch {
    // storage unavailable (private mode); non-critical
  }
}

export function lastWorkspace(): string | null {
  try {
    return localStorage.getItem(LAST_WORKSPACE_KEY);
  } catch {
    return null;
  }
}
