import type { AlignmentStatus, ChangeType } from "@learnapy/domain";
import { cn } from "@learnapy/ui";

export const CHANGE_LABEL: Record<ChangeType, string> = {
  new: "New",
  modified: "Modified",
  removed: "Removed",
  renumbered: "Renumbered",
  moved: "Moved",
  changed_level: "Changed level",
  changed_track: "Changed track",
  changed_prerequisite: "Changed prerequisite",
  formatting_only: "Formatting only",
  unchanged: "Unchanged",
  unresolved: "Unresolved",
};

export const CHANGE_VARIANT: Record<ChangeType, "success" | "sky" | "warning" | "danger" | "neutral" | "accent" | "gold"> = {
  new: "success",
  modified: "warning",
  removed: "danger",
  renumbered: "sky",
  moved: "sky",
  changed_level: "accent",
  changed_track: "accent",
  changed_prerequisite: "gold",
  formatting_only: "neutral",
  unchanged: "neutral",
  unresolved: "danger",
};

/** Plain-language reason a revision exists, used when the detailed detector explanation is not available to the viewer. */
export const CHANGE_REASON: Record<ChangeType, string> = {
  new: "Appeared in a newly approved version of the official document.",
  modified: "The official wording changed materially compared with the previous approved version.",
  removed: "No longer present in the latest approved version of the official document.",
  renumbered: "Same wording under a different official number.",
  moved: "Same wording, moved to a different strand or section.",
  changed_level: "The same objective now belongs to a different level.",
  changed_track: "The same objective now belongs to a different track or programme.",
  changed_prerequisite: "Wording is unchanged but its prerequisites changed.",
  formatting_only: "Only spacing, punctuation, capitalisation or layout changed; the meaning is the same.",
  unchanged: "No change.",
  unresolved: "The detector could not decide automatically; a reviewer resolved it.",
};

export const ALIGNMENT_LABEL: Record<AlignmentStatus, string> = {
  aligned: "Aligned",
  partially_aligned: "Partially aligned",
  alignment_pending: "Alignment pending",
  review_required: "Review required",
  outdated: "Outdated",
  superseded: "Superseded",
  not_mapped: "Not mapped",
};

export const ALIGNMENT_VARIANT: Record<AlignmentStatus, "success" | "sky" | "warning" | "danger" | "neutral"> = {
  aligned: "success",
  partially_aligned: "sky",
  alignment_pending: "neutral",
  review_required: "warning",
  outdated: "danger",
  superseded: "neutral",
  not_mapped: "neutral",
};

type Op = { kind: "same" | "add" | "del"; text: string };

/** Word-level LCS diff; official wording is short, so O(n·m) is fine. */
export function diffWords(before: string, after: string): Op[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  const push = (kind: Op["kind"], text: string) => {
    const last = ops.at(-1);
    if (last?.kind === kind) last.text += text;
    else ops.push({ kind, text });
  };
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]!);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) push("del", a[i++]!);
    else push("add", b[j++]!);
  }
  while (i < a.length) push("del", a[i++]!);
  while (j < b.length) push("add", b[j++]!);
  return ops;
}

/** Renders one side of a comparison; removed words are struck on the left, added words marked on the right. */
export function DiffText({ before, after, side }: { before: string; after: string; side: "before" | "after" }) {
  const ops = diffWords(before, after);
  return (
    <p className="whitespace-pre-wrap text-base leading-relaxed">
      {ops.map((op, k) => {
        if (op.kind === "same") return <span key={k}>{op.text}</span>;
        if (side === "before" && op.kind === "del")
          return (
            <del key={k} className={cn("rounded-sm bg-danger-soft px-0.5 text-danger-text decoration-2")}>
              {op.text}
            </del>
          );
        if (side === "after" && op.kind === "add")
          return (
            <ins key={k} className="rounded-sm bg-grow-soft px-0.5 text-grow-text no-underline">
              {op.text}
            </ins>
          );
        return null;
      })}
    </p>
  );
}

export function SourceRefLine({ sourceRef, title }: { sourceRef: { url: string | null; page: number | null; section: string | null }; title?: string | null }) {
  if (!sourceRef.url) return <span className="text-muted-foreground">No source reference</span>;
  return (
    <span>
      <a href={sourceRef.url} target="_blank" rel="noopener noreferrer" className="rounded-sm font-bold text-link hover:underline">
        {title ?? new URL(sourceRef.url).pathname.split("/").pop()}
      </a>
      {sourceRef.page ? <span className="text-muted-foreground"> · page {sourceRef.page}</span> : null}
      {sourceRef.section ? <span className="text-muted-foreground"> · {sourceRef.section}</span> : null}
    </span>
  );
}
