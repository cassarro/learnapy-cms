import type { Permission } from "./permissions.js";

export type ModuleStatus = "available" | "planned";

export interface StudioModule {
  id: string;
  label: string;
  path: string;
  status: ModuleStatus;
  /** Roadmap phase in which the module is delivered. */
  phase: number;
  requiredPermission: Permission;
  summary: string;
}

/** Navigation modules. Status reflects what is actually implemented. */
export const STUDIO_MODULES: readonly StudioModule[] = [
  { id: "overview", label: "Overview", path: "overview", status: "available", phase: 1, requiredPermission: "workspace.read", summary: "Workspace summary, your roles and recent activity." },
  { id: "curriculum", label: "Curriculum", path: "curriculum", status: "available", phase: 2, requiredPermission: "curriculum.read", summary: "Official curricula, sources, sync history, versions, detected changes and coverage." },
  { id: "objectives", label: "Learning Objectives", path: "objectives", status: "available", phase: 2, requiredPermission: "objectives.read", summary: "Searchable objective catalogue with official wording, revisions, alignment and coverage." },
  { id: "content", label: "Content Library", path: "content", status: "planned", phase: 3, requiredPermission: "content.read", summary: "Lessons, explanations, questions and activities with immutable versions." },
  { id: "ai-generation", label: "AI Generation", path: "ai-generation", status: "planned", phase: 6, requiredPermission: "ai.generate", summary: "Objective-aligned drafts generated asynchronously, always human-reviewed." },
  { id: "templates", label: "Activity Templates", path: "templates", status: "planned", phase: 3, requiredPermission: "templates.read", summary: "Schema-driven activity types rendered by the Learning App." },
  { id: "media", label: "Media Library", path: "media", status: "planned", phase: 3, requiredPermission: "media.read", summary: "Images, audio and video with alt-text and licensing metadata." },
  { id: "review", label: "Review Queue", path: "review", status: "planned", phase: 4, requiredPermission: "review.read", summary: "Checklists, comments and approvals with separation of duties." },
  { id: "publishing", label: "Publishing", path: "publishing", status: "planned", phase: 5, requiredPermission: "publishing.read", summary: "Immutable releases served through the Content Delivery API." },
  { id: "analytics", label: "Analytics", path: "analytics", status: "planned", phase: 7, requiredPermission: "analytics.read", summary: "Aggregate content analytics. No learner-level data." },
  { id: "settings", label: "Settings", path: "settings", status: "available", phase: 1, requiredPermission: "workspace.read", summary: "Workspace details, members and roles, audit log." },
];
