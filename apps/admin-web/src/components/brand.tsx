import { cn } from "@learnapy/ui";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <path d="M10 8v16h12" stroke="#fff" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="21" cy="11" r="3" fill="#A5B4FC" />
    </svg>
  );
}

export function BrandLockup({ inverted = false }: { inverted?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark className={inverted ? "text-teal-500" : "text-primary"} />
      <div className="leading-tight">
        <div className={cn("text-sm font-semibold", inverted ? "text-white" : "text-foreground")}>Learnapy</div>
        <div className={cn("text-xs", inverted ? "text-sidebar-foreground" : "text-muted-foreground")}>Content Studio</div>
      </div>
    </div>
  );
}
