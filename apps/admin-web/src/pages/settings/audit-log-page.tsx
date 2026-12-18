import { Alert, Badge, Button, Card, EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@learnapy/ui";
import { Mascot } from "../../components/brand";
import { ErrorState, TableSkeleton } from "../../components/states";
import { useAuditEvents } from "../../hooks/queries";
import { auditActionLabel, formatDateTime } from "../../lib/format";
import { useCan, useCurrentWorkspace } from "../../session/session";

const OUTCOME_VARIANT = { success: "success", denied: "danger", failure: "warning" } as const;

export function AuditLogPage() {
  const { workspace } = useCurrentWorkspace();
  const canRead = useCan("audit.read");
  const audit = useAuditEvents(workspace.id, 25, canRead);

  if (!canRead) return <Alert variant="warning" title="Restricted">You do not have permission to view the audit log.</Alert>;

  const events = audit.data?.pages.flatMap((p) => p.events) ?? [];

  return (
    <div className="grid gap-4">
      <p className="text-base text-muted-foreground">
        Security-relevant actions in this workspace, newest first. Each entry has a reference ID that matches server logs.
      </p>
      <Card className="overflow-hidden">
        {audit.isPending ? (
          <TableSkeleton />
        ) : audit.isError ? (
          <div className="p-4">
            <ErrorState error={audit.error} onRetry={() => audit.refetch()} />
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            illustration={<Mascot pose="peek" size={96} />}
            title="No audit events yet" description="Membership changes and access denials will appear here." className="rounded-none border-0 bg-transparent" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Outcome</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead className="hidden lg:table-cell">Reference</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    <time dateTime={e.occurredAt}>{formatDateTime(e.occurredAt)}</time>
                  </TableCell>
                  <TableCell>
                    <p className="font-bold">{auditActionLabel(e.action)}</p>
                    {typeof e.metadata["permission"] === "string" ? (
                      <p className="font-mono text-xs text-muted-foreground">{e.metadata["permission"]}</p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <Badge variant={OUTCOME_VARIANT[e.outcome]}>{e.outcome}</Badge>
                  </TableCell>
                  <TableCell className="max-w-[16rem] truncate">{e.actor.email ?? e.actor.uid}</TableCell>
                  <TableCell className="hidden font-mono text-xs text-muted-foreground lg:table-cell">{e.correlationId}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {audit.hasNextPage ? (
        <div className="flex justify-center">
          <Button variant="secondary" loading={audit.isFetchingNextPage} onClick={() => audit.fetchNextPage()}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}
