import type { ReactNode } from "react";
import { BrandLockup, Mascot, type MascotPose } from "../components/brand";
import { EnvironmentBadge } from "../layout/header";

export function AuthLayout({
  title,
  description,
  mascot = "waving",
  children,
}: {
  title: string;
  description?: ReactNode;
  mascot?: MascotPose;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <BrandLockup />
        <EnvironmentBadge />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 pb-12 pt-4 sm:px-6">
        <div className="w-full max-w-[28rem]">
          <div className="flex flex-col items-center gap-3 text-center">
            <Mascot pose={mascot} size={128} />
            <h1 className="text-[clamp(1.6rem,4vw,2rem)] font-extrabold leading-tight tracking-[-0.02em]">{title}</h1>
            {description ? <p className="max-w-sm text-base text-muted-foreground">{description}</p> : null}
          </div>
          <div className="mt-6 rounded-card border-2 bg-card p-6 shadow-card sm:p-7">{children}</div>
        </div>
      </main>
      <footer className="px-6 pb-6 text-center text-xs font-semibold text-muted-foreground">
        Learnapy Content Studio · cms.learnapy.com
      </footer>
    </div>
  );
}
