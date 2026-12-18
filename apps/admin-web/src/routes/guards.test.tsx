import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@learnapy/content-contracts";
import { ApiError, type ApiClient } from "../lib/api";
import type { AuthState } from "../auth/auth-context";
import type * as AuthModule from "../auth/auth-context";

const authState: { current: Partial<AuthState> } = { current: {} };

vi.mock("../auth/auth-context", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthModule>()),
  useAuth: () => authState.current,
}));

const { routes } = await import("./router");

function api(get: ApiClient["get"]): ApiClient {
  return { get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const me: MeResponse = {
  user: { uid: "u1", email: "creator@example.test", displayName: "Casey Creator", emailVerified: true },
  isPlatformAdmin: false,
  platformRoles: [],
  platformPermissions: [],
  workspaces: [
    {
      workspace: {
        id: "ws1",
        organisationId: "org1",
        name: "Synthetic Workspace",
        slug: "synthetic",
        description: "",
        defaultLocale: "en-GB",
        curriculumWorkspaceIds: [],
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        createdBy: "seed",
      },
      organisation: { id: "org1", name: "Synthetic Org", slug: "org", status: "active" },
      roles: ["content_creator"],
      permissions: ["workspace.read", "curriculum.read", "objectives.read", "content.read", "templates.read", "media.read", "ai.generate"],
    },
  ],
};

beforeEach(() => {
  authState.current = {};
});

describe("route protection", () => {
  it("redirects signed-out users to sign-in with the intended destination", async () => {
    authState.current = { status: "signed-out", user: null, api: api(vi.fn()) };
    const router = renderAt("/w/ws1/settings");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/sign-in");
    expect(router.state.location.search).toBe(`?redirect=${encodeURIComponent("/w/ws1/settings")}`);
  });

  it("shows the no-access screen when the API returns NO_ACCESS", async () => {
    const get = vi.fn().mockRejectedValue(new ApiError(403, "NO_ACCESS", "no access", "c1"));
    authState.current = { status: "signed-in", user: { uid: "u2", email: "x@example.test" } as AuthState["user"], api: api(get) };
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "No access yet" })).toBeTruthy();
  });

  it("shows the verify-email screen when the API returns EMAIL_NOT_VERIFIED", async () => {
    const get = vi.fn().mockRejectedValue(new ApiError(403, "EMAIL_NOT_VERIFIED", "verify", "c1"));
    authState.current = { status: "signed-in", user: { uid: "u3" } as AuthState["user"], api: api(get) };
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeTruthy();
  });

  it("renders the shell with planned modules marked and permission-filtered navigation", async () => {
    authState.current = { status: "signed-in", user: { uid: "u1" } as AuthState["user"], api: api(vi.fn().mockResolvedValue(me)) };
    renderAt("/");
    expect(await screen.findByRole("heading", { name: /Welcome back, Casey/ })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav.textContent).toContain("Curriculum");
    expect(nav.textContent).toContain("Planned");
    // content_creator lacks review.read / publishing.read / analytics.read
    expect(nav.textContent).not.toContain("Review Queue");
    expect(nav.textContent).not.toContain("Analytics");
  });

  it("refuses workspaces the user is not a member of", async () => {
    authState.current = { status: "signed-in", user: { uid: "u1" } as AuthState["user"], api: api(vi.fn().mockResolvedValue(me)) };
    renderAt("/w/ws-other/overview");
    expect(await screen.findByText("Workspace unavailable")).toBeTruthy();
  });

  it("refuses platform administration to non-admins", async () => {
    authState.current = { status: "signed-in", user: { uid: "u1" } as AuthState["user"], api: api(vi.fn().mockResolvedValue(me)) };
    renderAt("/platform/organisations");
    expect(await screen.findByText("Platform staff only")).toBeTruthy();
  });

  it("keeps organisation administration from curriculum staff", async () => {
    const staff = { ...me, platformRoles: ["curriculum_admin"], platformPermissions: ["canonical.read", "canonical.sources.manage", "canonical.review"] };
    authState.current = { status: "signed-in", user: { uid: "u1" } as AuthState["user"], api: api(vi.fn().mockResolvedValue(staff)) };
    renderAt("/platform/organisations");
    expect(await screen.findByText("Platform administrators only")).toBeTruthy();
  });
});
