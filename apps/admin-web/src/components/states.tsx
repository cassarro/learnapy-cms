import { Button, Skeleton, Spinner } from "@learnapy/ui";
import { RefreshCw } from "lucide-react";
import { ApiError, describeError } from "../lib/api";
import { Mascot } from "./brand";

export function FullPageSpinner({ label = "Loading Content Studio" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
      <Mascot pose="waving" size={96} className="motion-safe:animate-pulse" />
      <Spinner label={label} />
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  title = "Something went wrong",
  compact = false,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  /** Inline banner without the mascot, for use inside dense cards. */
  compact?: boolean;
}) {
  const correlationId = error instanceof ApiError ? error.correlationId : null;
  return (
    <div
      role="alert"
      className={
        compact
          ? "flex flex-col gap-2 rounded-lg border-2 border-danger-border bg-danger-soft p-4 text-sm text-danger-text"
          : "flex flex-col items-center gap-3 rounded-card border-2 border-danger-border bg-danger-soft/60 px-6 py-8 text-center text-danger-text"
      }
    >
      {compact ? null : <Mascot pose="worried" size={104} />}
      <div className="grid gap-1">
        <p className="font-extrabold">{title}</p>
        <p className="text-sm leading-relaxed">{describeError(error)}</p>
        {correlationId ? <p className="font-mono text-xs">Reference: {correlationId}</p> : null}
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" className={compact ? "self-start" : undefined} onClick={onRetry}>
          <RefreshCw aria-hidden="true" /> Try again
        </Button>
      ) : null}
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-3 p-5" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}
