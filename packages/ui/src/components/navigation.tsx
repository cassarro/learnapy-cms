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
      <ol className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
              {i > 0 ? <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" /> : null}
              {last || !item.href ? (
                <span className={cn("truncate", last && "font-medium text-foreground")} aria-current={last ? "page" : undefined}>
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
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="grid min-w-0 gap-1">
        {eyebrow ? <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{eyebrow}</div> : null}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description ? <p className="max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Toaster() {
  return <SonnerToaster position="top-right" richColors closeButton toastOptions={{ duration: 5000 }} />;
}

export { toast } from "sonner";
