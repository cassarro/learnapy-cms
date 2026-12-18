const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : dateTime.format(d);
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : dateOnly.format(d);
}

const ACTION_LABELS: Record<string, string> = {
  "membership.created": "Member added",
  "membership.roles_updated": "Member roles changed",
  "membership.removed": "Member removed",
  "organisation.created": "Organisation created",
  "workspace.created": "Workspace created",
  "authz.denied": "Access denied",
};

export function auditActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}
