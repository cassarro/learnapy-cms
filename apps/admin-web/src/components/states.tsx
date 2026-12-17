import { Alert, Button, Skeleton, Spinner } from "@learnapy/ui";
import { RefreshCw } from "lucide-react";
import { ApiError, describeError } from "../lib/api";

export function FullPageSpinner({ label = "Loading Content Studio" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Spinner label={label} />
    </div>
  );
}

export function ErrorState({ error, onRetry, title = "Something went wrong" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const correlationId = error instanceof ApiError ? error.correlationId : null;
  return (
    <Alert variant="danger" title={title}>
      <p>{describeError(error)}</p>
      {correlationId ? <p className="mt-1 font-mono text-xs opacity-80">Reference: {correlationId}</p> : null}
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          <RefreshCw aria-hidden="true" /> Try again
        </Button>
      ) : null}
    </Alert>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-3 p-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}
