import { NavLink, useSearchParams } from "react-router";
import { Label, Select, cn } from "@learnapy/ui";
import { taxonomyLookup, type CatalogResponse } from "./catalog";

export interface TabDef {
  id: string;
  label: string;
}

/** Route-backed tabs: each tab is a URL so it can be linked, bookmarked and restored. */
export function TabNav({ tabs, base, label }: { tabs: TabDef[]; base: string; label: string }) {
  const [params] = useSearchParams();
  const cw = params.get("cw");
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b-2 border-border px-1">
        {tabs.map((t) => (
          <li key={t.id}>
            <NavLink
              to={`${base}/${t.id}${cw ? `?cw=${encodeURIComponent(cw)}` : ""}`}
              className={({ isActive }) =>
                cn(
                  "-mb-0.5 inline-flex min-h-11 items-center rounded-t-md border-b-[3px] px-3.5 text-sm font-extrabold transition-colors duration-[120ms]",
                  isActive ? "border-primary-deep text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )
              }
            >
              {t.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Selected curriculum lives in `?cw=` so Explorer, Versions and Objectives share it. */
export function useSelectedCurriculum(catalog: CatalogResponse | undefined): [string | null, (id: string) => void] {
  const [params, setParams] = useSearchParams();
  const requested = params.get("cw");
  const curricula = catalog?.curricula ?? [];
  const fallback = curricula.find((c) => c.linked) ?? curricula[0];
  const selected = curricula.some((c) => c.id === requested) ? requested : (fallback?.id ?? null);
  const set = (id: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("cw", id);
        return next;
      },
      { replace: true },
    );
  return [selected, set];
}

export function CurriculumPicker({ catalog, value, onChange, id = "curriculum-picker" }: { catalog: CatalogResponse; value: string | null; onChange: (id: string) => void; id?: string }) {
  const t = taxonomyLookup(catalog);
  const linked = catalog.curricula.filter((c) => c.linked);
  const others = catalog.curricula.filter((c) => !c.linked);
  const option = (c: CatalogResponse["curricula"][number]) => (
    <option key={c.id} value={c.id}>
      {t.curriculum(c)} — {t.jurisdiction(c.jurisdictionId)}
    </option>
  );
  return (
    <div className="grid gap-1.5 sm:max-w-md">
      <Label htmlFor={id}>Curriculum</Label>
      <Select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        {linked.length && others.length ? (
          <>
            <optgroup label="Selected by this workspace">{linked.map(option)}</optgroup>
            <optgroup label="Other curricula">{others.map(option)}</optgroup>
          </>
        ) : (
          catalog.curricula.map(option)
        )}
      </Select>
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="grid gap-1 rounded-lg border-2 border-border bg-surface p-4">
      <p className="text-xs font-extrabold uppercase tracking-[0.05em] text-muted-foreground">{label}</p>
      <p className="text-2xl font-extrabold tabular-nums leading-none">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
