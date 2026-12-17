import { Link, useNavigate } from "react-router";
import { Building2, Check, ChevronsUpDown, LogOut, Menu, ShieldCheck } from "lucide-react";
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
        <Button variant="outline" className="h-10 min-w-0 max-w-[18rem] flex-1 justify-between gap-2 px-3 sm:flex-none" aria-label="Switch workspace">
          <span className="flex min-w-0 flex-1 flex-col items-start text-left leading-tight">
            <span className="hidden text-[10px] font-medium uppercase tracking-wide text-muted-foreground sm:block">Workspace</span>
            <span className="w-full truncate text-sm">{current?.workspace.name ?? "Select workspace"}</span>
          </span>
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
              <span className="truncate text-xs text-muted-foreground">{w.organisation.name}</span>
            </span>
            {current?.workspace.id === w.workspace.id ? <Check className="!text-primary" aria-label="Current workspace" /> : null}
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
        <Button variant="ghost" className="h-10 gap-2 px-2" aria-label={`Account menu for ${name}`}>
          <Avatar name={name} />
          <span className="hidden max-w-[10rem] truncate text-sm md:inline">{name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <div className="px-2 py-2">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>
          <div className="mt-2 flex flex-wrap gap-1">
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
    <Badge variant="warning" className="hidden sm:inline-flex" title="This is not the production environment">
      {env.toUpperCase()}
      {emulator ? " · Emulators" : ""}
    </Badge>
  );
}

export function Header({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-surface/95 px-4 backdrop-blur sm:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMenu} aria-label="Open navigation">
        <Menu aria-hidden="true" />
      </Button>
      <WorkspaceSwitcher />
      <div className="ml-auto flex shrink-0 items-center gap-3">
        <EnvironmentBadge />
        <UserMenu />
      </div>
    </header>
  );
}
