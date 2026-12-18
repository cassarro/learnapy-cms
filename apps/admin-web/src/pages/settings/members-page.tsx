import { useState, type FormEvent } from "react";
import { Ellipsis, Plus } from "lucide-react";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@learnapy/ui";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, WORKSPACE_ROLES, type WorkspaceRole } from "@learnapy/domain";
import { addMemberRequestSchema, type MemberDto } from "@learnapy/content-contracts";
import { Mascot } from "../../components/brand";
import { ErrorState, TableSkeleton } from "../../components/states";
import { RoleBadges } from "../../components/role-badges";
import { useMemberMutations, useMembers } from "../../hooks/queries";
import { describeError } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useCan, useCurrentWorkspace, useSession } from "../../session/session";

function RolePicker({ value, onChange, error }: { value: WorkspaceRole[]; onChange: (roles: WorkspaceRole[]) => void; error?: string | undefined }) {
  return (
    <fieldset className="grid gap-2" aria-describedby={error ? "roles-error" : undefined}>
      <legend className="mb-1 text-sm font-bold">Roles</legend>
      {WORKSPACE_ROLES.map((role) => {
        const id = `role-${role}`;
        return (
          <div
            key={role}
            className="flex items-start gap-3 rounded-md border-2 bg-surface p-3 transition-colors has-[[data-state=checked]]:border-grow-border has-[[data-state=checked]]:bg-grow-soft/50"
          >
            <Checkbox
              id={id}
              checked={value.includes(role)}
              onCheckedChange={(checked) => onChange(checked ? [...value, role] : value.filter((r) => r !== role))}
              className="mt-px"
            />
            <div className="grid gap-0.5">
              <Label htmlFor={id}>{ROLE_LABELS[role]}</Label>
              <p className="text-sm text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</p>
            </div>
          </div>
        );
      })}
      {error ? (
        <p id="roles-error" role="alert" className="text-sm font-bold text-danger-text">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function AddMemberDialog({ workspaceId, open, onOpenChange }: { workspaceId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { add } = useMemberMutations(workspaceId);
  const [email, setEmail] = useState("");
  const [roles, setRoles] = useState<WorkspaceRole[]>([]);
  const [errors, setErrors] = useState<{ email?: string; roles?: string }>({});

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = addMemberRequestSchema.safeParse({ email, roles });
    if (!parsed.success) {
      const fieldErrors: { email?: string; roles?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] === "roles" ? "roles" : "email";
        fieldErrors[key] ??= key === "email" ? "Enter a valid email address" : issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    add.mutate(parsed.data, {
      onSuccess: () => {
        toast.success(`${parsed.data.email} added to the workspace`);
        setEmail("");
        setRoles([]);
        onOpenChange(false);
      },
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) add.reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add member</DialogTitle>
            <DialogDescription>The person must already have a Learnapy account. Access applies to this workspace only.</DialogDescription>
          </DialogHeader>
          {add.isError ? <Alert variant="danger">{describeError(add.error)}</Alert> : null}
          <Field id="member-email" label="Email" error={errors.email}>
            {(aria) => <Input {...aria} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />}
          </Field>
          <RolePicker value={roles} onChange={setRoles} error={errors.roles} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={add.isPending}>
              Add member
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditRolesDialog({ workspaceId, member, onClose }: { workspaceId: string; member: MemberDto; onClose: () => void }) {
  const { update } = useMemberMutations(workspaceId);
  const [roles, setRoles] = useState<WorkspaceRole[]>(member.roles);
  const [error, setError] = useState<string | undefined>();

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (roles.length === 0) return setError("Select at least one role");
            setError(undefined);
            update.mutate(
              { uid: member.uid, roles },
              {
                onSuccess: () => {
                  toast.success(`Roles updated for ${member.email}`);
                  onClose();
                },
              },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>Edit roles</DialogTitle>
            <DialogDescription>{member.email}</DialogDescription>
          </DialogHeader>
          {update.isError ? <Alert variant="danger">{describeError(update.error)}</Alert> : null}
          <RolePicker value={roles} onChange={setRoles} error={error} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={update.isPending}>
              Save roles
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveMemberDialog({ workspaceId, member, onClose }: { workspaceId: string; member: MemberDto; onClose: () => void }) {
  const { remove } = useMemberMutations(workspaceId);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove member?</DialogTitle>
          <DialogDescription>
            {member.email} will immediately lose access to this workspace. Their Learnapy account is not affected.
          </DialogDescription>
        </DialogHeader>
        {remove.isError ? <Alert variant="danger">{describeError(remove.error)}</Alert> : null}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(member.uid, {
                onSuccess: () => {
                  toast.success(`${member.email} removed`);
                  onClose();
                },
              })
            }
          >
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MembersPage() {
  const me = useSession();
  const { workspace } = useCurrentWorkspace();
  const canRead = useCan("members.read");
  const canManage = useCan("members.manage");
  const members = useMembers(workspace.id, canRead);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<MemberDto | null>(null);
  const [removing, setRemoving] = useState<MemberDto | null>(null);

  if (!canRead) {
    return <Alert variant="warning" title="Restricted">You do not have permission to view members of this workspace.</Alert>;
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-base text-muted-foreground">People with access to this workspace, directly or through their organisation.</p>
        {canManage ? (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" /> Add member
          </Button>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        {members.isPending ? (
          <TableSkeleton />
        ) : members.isError ? (
          <div className="p-4">
            <ErrorState error={members.error} onRetry={() => members.refetch()} />
          </div>
        ) : members.data.members.length === 0 ? (
          <EmptyState illustration={<Mascot pose="peek" size={96} />} title="No members yet" description="Add people to start collaborating." className="rounded-none border-0 bg-transparent" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Member</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Access via</TableHead>
                <TableHead className="hidden md:table-cell">Updated</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.data.members.map((m) => {
                const isSelf = m.uid === me.user.uid;
                const editable = canManage && !isSelf && m.scopeType === "workspace";
                return (
                  <TableRow key={`${m.scopeType}-${m.uid}`}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar name={m.displayName ?? m.email} />
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 truncate font-bold">
                            {m.displayName ?? m.email} {isSelf ? <Badge variant="neutral">You</Badge> : null}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <RoleBadges roles={m.roles} />
                    </TableCell>
                    <TableCell>
                      {m.scopeType === "organisation" ? <Badge variant="accent">Organisation</Badge> : <Badge variant="outline">Workspace</Badge>}
                      {m.status !== "active" ? <Badge variant="danger" className="ml-1">{m.status}</Badge> : null}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{formatDate(m.updatedAt)}</TableCell>
                    <TableCell>
                      {editable ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.email}`}>
                              <Ellipsis aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setEditing(m)}>Edit roles</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setRemoving(m)} className="text-danger-text data-[highlighted]:bg-danger-soft data-[highlighted]:text-danger-text">
                              Remove from workspace
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {canManage ? <AddMemberDialog workspaceId={workspace.id} open={adding} onOpenChange={setAdding} /> : null}
      {editing ? <EditRolesDialog workspaceId={workspace.id} member={editing} onClose={() => setEditing(null)} /> : null}
      {removing ? <RemoveMemberDialog workspaceId={workspace.id} member={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}
