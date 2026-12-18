import * as React from "react";
import { ChevronRight } from "lucide-react";
import { Toaster as SonnerToaster } from "sonner";
import { cn } from "../lib/cn.js";

export interface BreadcrumbItem {
  label: string;
  /** Rendered as a link by `renderLink` when present; the last item is always the current page. */
  href?: string;
}

export function Breadcrumbs({
  items,
  renderLink,
  className,
}: {
  items: BreadcrumbItem[];
  renderLink: (item: BreadcrumbItem & { href: string }) => React.ReactNode;
  className?: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <ol className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-muted-foreground">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
              {i > 0 ? <ChevronRight className="size-4 shrink-0" strokeWidth={2.2} aria-hidden="true" /> : null}
              {last || !item.href ? (
                <span className={cn("truncate", last && "font-bold text-foreground")} aria-current={last ? "page" : undefined}>
                  {item.label}
                </span>
              ) : (
                renderLink({ ...item, href: item.href })
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="grid min-w-0 gap-1.5">
        {eyebrow ? <div className="text-xs font-extrabold uppercase tracking-[0.06em] text-grow-text">{eyebrow}</div> : null}
        <h1 className="text-[clamp(1.5rem,3vw,2rem)] font-extrabold leading-tight tracking-[-0.02em] text-foreground">{title}</h1>
        {description ? <p className="max-w-3xl text-base text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-3">{actions}</div> : null}
    </div>
  );
}

export function Toaster() {
  return (
    <SonnerToaster
      position="top-right"
      closeButton
      toastOptions={{
        duration: 5000,
        classNames: {
          toast: "!rounded-lg !border-2 !font-sans !text-sm !font-semibold !shadow-overlay",
          success: "!border-grow-border !bg-grow-soft !text-grow-text",
          error: "!border-danger-border !bg-danger-soft !text-danger-text",
          info: "!border-sky !bg-sky-soft !text-sky-text",
          warning: "!border-warning !bg-warning-soft !text-warning-text",
          closeButton: "!border-2 !border-border !bg-surface !text-muted-foreground",
        },
      }}
    />
  );
}

export { toast } from "sonner";
