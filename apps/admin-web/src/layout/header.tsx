import { Link, useNavigate } from "react-router";
import { Building2, Check, ChevronDown, ChevronsUpDown, FlaskConical, LogOut, Menu, ShieldCheck } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from "@learnapy/ui";
import { ROLE_LABELS } from "@learnapy/domain";
import { useAuth } from "../auth/auth-context";
import { BrandMark } from "../components/brand";
import { config } from "../config";
import { rememberWorkspace, useOptionalWorkspace, useSession } from "../session/session";

export function WorkspaceSwitcher() {
  const me = useSession();
  const current = useOptionalWorkspace();
  const navigate = useNavigate();

  if (me.workspaces.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          className="min-w-0 max-w-[20rem] flex-1 justify-between gap-3 px-3.5 py-1.5 sm:flex-none"
        >
          <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left leading-tight">
            <span className="hidden text-[0.6875rem] font-extrabold uppercase tracking-[0.06em] text-muted-foreground sm:block">Workspace</span>
            <span className="w-full truncate text-[0.95rem]">{current?.workspace.name ?? "Select workspace"}</span>
          </span>
          <span className="sr-only">, switch workspace</span>
          <ChevronsUpDown className="text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuLabel>Your workspaces</DropdownMenuLabel>
        {me.workspaces.map((w) => (
          <DropdownMenuItem
            key={w.workspace.id}
            onSelect={() => {
              rememberWorkspace(w.workspace.id);
              navigate(`/w/${w.workspace.id}/overview`);
            }}
          >
            <Building2 aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{w.workspace.name}</span>
              <span className="truncate text-xs font-medium text-muted-foreground">{w.organisation.name}</span>
            </span>
            {current?.workspace.id === w.workspace.id ? <Check className="!text-grow-text" aria-label="Current workspace" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function UserMenu() {
  const me = useSession();
  const workspace = useOptionalWorkspace();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const name = me.user.displayName ?? me.user.email ?? "Account";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2.5 px-2 text-foreground">
          <Avatar name={name} />
          <span className="sr-only">Account menu for </span>
          <span className="sr-only max-w-[10rem] truncate text-[0.95rem] md:not-sr-only">{name}</span>
          <ChevronDown className="hidden text-muted-foreground md:block" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <div className="px-2.5 py-2">
          <p className="truncate text-sm font-extrabold">{name}</p>
          <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>
          <div className="mt-2.5 flex flex-wrap gap-1">
            {me.isPlatformAdmin ? <Badge variant="accent">{ROLE_LABELS.platform_admin}</Badge> : null}
            {workspace?.roles.map((r) => (
              <Badge key={r}>{ROLE_LABELS[r]}</Badge>
            ))}
          </div>
        </div>
        <DropdownMenuSeparator />
        {me.isPlatformAdmin ? (
          <DropdownMenuItem asChild>
            <Link to="/platform/organisations">
              <ShieldCheck aria-hidden="true" /> Platform administration
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          onSelect={async () => {
            await signOut();
            toast.success("You have been signed out");
            navigate("/sign-in", { replace: true });
          }}
        >
          <LogOut aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function EnvironmentBadge() {
  const env = config?.VITE_APP_ENV;
  if (!env || env === "prod") return null;
  const emulator = Boolean(config?.VITE_FIREBASE_AUTH_EMULATOR_URL);
  return (
    <Badge variant="gold" className="hidden sm:inline-flex" title="This is not the production environment">
      <FlaskConical aria-hidden="true" />
      {env.toUpperCase()}
      {emulator ? " · Emulators" : ""}
    </Badge>
  );
}

export function Header({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="sticky top-0 z-30 flex h-[72px] items-center gap-3 border-b-2 bg-[rgb(255_252_246/0.88)] px-4 backdrop-blur-[14px] sm:px-6 lg:px-8">
      <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" onClick={onOpenMenu} aria-label="Open navigation">
        <Menu aria-hidden="true" />
      </Button>
      <BrandMark className="hidden size-9 sm:block lg:hidden" />
      <WorkspaceSwitcher />
      <div className="ml-auto flex shrink-0 items-center gap-3">
        <EnvironmentBadge />
        <UserMenu />
      </div>
    </header>
  );
}
