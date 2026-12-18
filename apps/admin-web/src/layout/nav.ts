import {
  BookOpen,
  ChartColumn,
  ClipboardCheck,
  Image,
  LayoutDashboard,
  Library,
  Puzzle,
  Send,
  Settings,
  Sparkles,
  Target,
  type LucideIcon,
} from "lucide-react";
import { STUDIO_MODULES, type Permission, type StudioModule } from "@learnapy/domain";

export const MODULE_ICONS: Record<string, LucideIcon> = {
  overview: LayoutDashboard,
  curriculum: BookOpen,
  objectives: Target,
  content: Library,
  "ai-generation": Sparkles,
  templates: Puzzle,
  media: Image,
  review: ClipboardCheck,
  publishing: Send,
  analytics: ChartColumn,
  settings: Settings,
};

/** Modules visible to a user: those whose read permission they hold in the workspace. */
export function visibleModules(permissions: readonly Permission[]): StudioModule[] {
  return STUDIO_MODULES.filter((m) => permissions.includes(m.requiredPermission));
}
