import type { ReactNode } from "react";
import { BrandLockup } from "../components/brand";
import { EnvironmentBadge } from "../layout/header";

export function AuthLayout({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(28rem,36rem)]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-10 lg:flex lg:flex-col lg:justify-between">
        <BrandLockup inverted />
        <div className="max-w-md">
          <p className="text-3xl font-semibold leading-tight text-white">Create, review and publish curriculum-aligned learning content.</p>
          <p className="mt-4 text-sm text-sidebar-foreground">
            Content Studio is the authoring workspace for Learnapy curriculum specialists, educators, reviewers and publishers.
          </p>
        </div>
        <p className="text-xs text-sidebar-muted">cms.learnapy.com</p>
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-teal-700/20 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 left-10 size-96 rounded-full bg-indigo-600/20 blur-3xl" />
      </aside>
      <main className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <BrandLockup />
          </div>
          <div className="mb-6 grid gap-2">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
              <EnvironmentBadge />
            </div>
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
