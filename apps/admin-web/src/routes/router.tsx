import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { STUDIO_MODULES } from "@learnapy/domain";
import type { RouteHandle } from "../layout/app-shell";
import { ForgotPasswordPage } from "../pages/forgot-password-page";
import { NotFoundPage } from "../pages/not-found-page";
import { OverviewPage } from "../pages/overview-page";
import { PlannedModulePage } from "../pages/planned-module-page";
import { OrganisationsPage } from "../pages/platform/organisations-page";
import { AuditLogPage } from "../pages/settings/audit-log-page";
import { GeneralSettingsPage } from "../pages/settings/general-page";
import { MembersPage } from "../pages/settings/members-page";
import { SettingsLayout } from "../pages/settings/settings-layout";
import { SignInPage } from "../pages/sign-in-page";
import { HomeRedirect, PlatformAdminOnly, PlatformRoute, RequireAuth, SessionGate, WorkspaceRoute } from "./guards";
import { TableSkeleton } from "../components/states";

const CurriculumPage = lazy(() => import("../pages/curriculum/curriculum-page").then((m) => ({ default: m.CurriculumPage })));
const ObjectivesPage = lazy(() => import("../pages/curriculum/objectives-page").then((m) => ({ default: m.ObjectivesPage })));
const deferred = (node: ReactNode) => <Suspense fallback={<TableSkeleton rows={6} />}>{node}</Suspense>;

const crumb = (fn: RouteHandle["crumb"]): RouteHandle => ({ crumb: fn });

const plannedRoutes: RouteObject[] = STUDIO_MODULES.filter((m) => m.status === "planned").map((m) => ({
  path: m.path,
  element: <PlannedModulePage moduleId={m.id} />,
  handle: crumb(() => ({ label: m.label })),
}));

export const routes: RouteObject[] = [
  { path: "/sign-in", element: <SignInPage /> },
  { path: "/forgot-password", element: <ForgotPasswordPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <SessionGate />,
        children: [
          { index: true, element: <HomeRedirect /> },
          {
            path: "w/:workspaceId",
            element: <WorkspaceRoute />,
            handle: crumb(({ workspace, params }) => ({
              label: workspace?.workspace.name ?? "Workspace",
              href: `/w/${params["workspaceId"]}/overview`,
            })),
            children: [
              { index: true, element: <Navigate to="overview" replace /> },
              { path: "overview", element: <OverviewPage />, handle: crumb(() => ({ label: "Overview" })) },
              { path: "curriculum/:tab?", element: deferred(<CurriculumPage />), handle: crumb(() => ({ label: "Curriculum" })) },
              { path: "objectives/:objectiveId?", element: deferred(<ObjectivesPage />), handle: crumb(() => ({ label: "Learning Objectives" })) },
              ...plannedRoutes,
              {
                path: "settings",
                element: <SettingsLayout />,
                handle: crumb(({ params }) => ({ label: "Settings", href: `/w/${params["workspaceId"]}/settings` })),
                children: [
                  { index: true, element: <GeneralSettingsPage />, handle: crumb(() => ({ label: "General" })) },
                  { path: "members", element: <MembersPage />, handle: crumb(() => ({ label: "Members" })) },
                  { path: "audit-log", element: <AuditLogPage />, handle: crumb(() => ({ label: "Audit log" })) },
                ],
              },
            ],
          },
          {
            path: "platform",
            element: <PlatformRoute />,
            handle: crumb(() => ({ label: "Platform" })),
            children: [
              { index: true, element: <HomeRedirect /> },
              {
                path: "organisations",
                element: (
                  <PlatformAdminOnly>
                    <OrganisationsPage />
                  </PlatformAdminOnly>
                ),
                handle: crumb(() => ({ label: "Organisations" })),
              },
              { path: "curriculum/:tab?", element: deferred(<CurriculumPage />), handle: crumb(() => ({ label: "Curriculum" })) },
              { path: "objectives/:objectiveId?", element: deferred(<ObjectivesPage />), handle: crumb(() => ({ label: "Learning Objectives" })) },
            ],
          },
        ],
      },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
];

export function createRouter() {
  return createBrowserRouter(routes);
}
