import { Clock } from "lucide-react";
import { Badge, EmptyState, PageHeader } from "@learnapy/ui";
import { STUDIO_MODULES } from "@learnapy/domain";

export function PlannedModulePage({ moduleId }: { moduleId: string }) {
  const module = STUDIO_MODULES.find((m) => m.id === moduleId);
  if (!module) return null;
  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {module.label} <Badge variant="neutral">Planned · Phase {module.phase}</Badge>
          </span>
        }
        description={module.summary}
      />
      <EmptyState
        icon={Clock}
        title={`${module.label} is not available yet`}
        description={
          <>
            This module is scheduled for Phase {module.phase} of the implementation roadmap. Nothing on this page is functional yet, and no
            data is shown.
          </>
        }
      />
    </div>
  );
}
