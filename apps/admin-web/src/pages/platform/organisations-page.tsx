import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  toast,
} from "@learnapy/ui";
import { createOrganisationRequestSchema, createWorkspaceRequestSchema, type OrganisationWithWorkspaces } from "@learnapy/content-contracts";
import { Mascot } from "../../components/brand";
import { ErrorState } from "../../components/states";
import { useOrganisations, usePlatformMutations } from "../../hooks/queries";
import { describeError } from "../../lib/api";

type Errors = Record<string, string>;

function issuesToErrors(issues: { path: PropertyKey[]; message: string }[]): Errors {
  const out: Errors = {};
  for (const i of issues) out[String(i.path[0])] ??= i.message;
  return out;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function CreateOrganisationDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { createOrganisation } = usePlatformMutations();
  const [values, setValues] = useState({ name: "", slug: "", countryCode: "" });
  const [errors, setErrors] = useState<Errors>({});

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = createOrganisationRequestSchema.safeParse({
      name: values.name,
      slug: values.slug,
      countryCode: values.countryCode.trim() ? values.countryCode.trim().toUpperCase() : null,
    });
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    createOrganisation.mutate(parsed.data, {
      onSuccess: () => {
        toast.success(`Organisation "${parsed.data.name}" created`);
        setValues({ name: "", slug: "", countryCode: "" });
        onOpenChange(false);
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New organisation</DialogTitle>
            <DialogDescription>An organisation groups workspaces for one customer or partner.</DialogDescription>
          </DialogHeader>
          {createOrganisation.isError ? <Alert variant="danger">{describeError(createOrganisation.error)}</Alert> : null}
          <Field id="org-name" label="Name" error={errors["name"]}>
            {(aria) => (
              <Input
                {...aria}
                value={values.name}
                onChange={(e) => setValues((v) => ({ ...v, name: e.target.value, slug: v.slug || slugify(e.target.value) }))}
              />
            )}
          </Field>
          <Field id="org-slug" label="Slug" error={errors["slug"]} hint="Lowercase letters, digits and hyphens.">
            {(aria) => <Input {...aria} value={values.slug} onChange={(e) => setValues((v) => ({ ...v, slug: e.target.value }))} />}
          </Field>
          <Field id="org-country" label="Country code (optional)" error={errors["countryCode"]} hint="ISO 3166-1 alpha-2, e.g. MT.">
            {(aria) => <Input {...aria} maxLength={2} value={values.countryCode} onChange={(e) => setValues((v) => ({ ...v, countryCode: e.target.value }))} />}
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createOrganisation.isPending}>
              Create organisation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateWorkspaceDialog({ organisation, onClose }: { organisation: OrganisationWithWorkspaces; onClose: () => void }) {
  const { createWorkspace } = usePlatformMutations();
  const [values, setValues] = useState({ name: "", slug: "", description: "", defaultLocale: "en-GB" });
  const [errors, setErrors] = useState<Errors>({});

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = createWorkspaceRequestSchema.safeParse(values);
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    createWorkspace.mutate(
      { ...parsed.data, organisationId: organisation.id },
      {
        onSuccess: () => {
          toast.success(`Workspace "${parsed.data.name}" created`);
          onClose();
        },
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New workspace</DialogTitle>
            <DialogDescription>In {organisation.name}.</DialogDescription>
          </DialogHeader>
          {createWorkspace.isError ? <Alert variant="danger">{describeError(createWorkspace.error)}</Alert> : null}
          <Field id="ws-name" label="Name" error={errors["name"]}>
            {(aria) => (
              <Input
                {...aria}
                value={values.name}
                onChange={(e) => setValues((v) => ({ ...v, name: e.target.value, slug: v.slug || slugify(e.target.value) }))}
              />
            )}
          </Field>
          <Field id="ws-slug" label="Slug" error={errors["slug"]}>
            {(aria) => <Input {...aria} value={values.slug} onChange={(e) => setValues((v) => ({ ...v, slug: e.target.value }))} />}
          </Field>
          <Field id="ws-locale" label="Default locale" error={errors["defaultLocale"]} hint="BCP-47, e.g. en-MT or mt-MT.">
            {(aria) => <Input {...aria} value={values.defaultLocale} onChange={(e) => setValues((v) => ({ ...v, defaultLocale: e.target.value }))} />}
          </Field>
          <Field id="ws-description" label="Description (optional)" error={errors["description"]}>
            {(aria) => <Textarea {...aria} value={values.description} onChange={(e) => setValues((v) => ({ ...v, description: e.target.value }))} />}
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={createWorkspace.isPending}>
              Create workspace
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OrganisationsPage() {
  const orgs = useOrganisations();
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [workspaceFor, setWorkspaceFor] = useState<OrganisationWithWorkspaces | null>(null);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Platform administration"
        title="Organisations"
        description="Organisations and their workspaces across Content Studio."
        actions={
          <Button onClick={() => setCreatingOrg(true)}>
            <Plus aria-hidden="true" /> New organisation
          </Button>
        }
      />
      {orgs.isPending ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : orgs.isError ? (
        <ErrorState error={orgs.error} onRetry={() => orgs.refetch()} />
      ) : orgs.data.organisations.length === 0 ? (
        <EmptyState
          illustration={<Mascot pose="peek" size={96} />}
          title="No organisations yet" description="Create the first organisation to start setting up workspaces." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {orgs.data.organisations.map((o) => (
            <Card key={o.id}>
              <CardHeader className="flex-row items-start justify-between gap-3">
                <div className="grid min-w-0 gap-1">
                  <CardTitle className="truncate">{o.name}</CardTitle>
                  <CardDescription className="font-mono text-xs">
                    {o.slug}
                    {o.countryCode ? ` · ${o.countryCode}` : ""}
                  </CardDescription>
                </div>
                <Badge variant={o.status === "active" ? "success" : "danger"}>{o.status}</Badge>
              </CardHeader>
              <CardContent className="grid gap-3">
                {o.workspaces.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No workspaces yet.</p>
                ) : (
                  <ul className="divide-y-2 overflow-hidden rounded-lg border-2 bg-surface">
                    {o.workspaces.map((w) => (
                      <li key={w.id} className="flex min-h-11 items-center justify-between gap-2 px-4 py-2 text-sm">
                        <Link to={`/w/${w.id}/overview`} className="truncate rounded-sm font-bold text-link hover:underline">
                          {w.name}
                        </Link>
                        <Badge variant="outline" className="shrink-0 font-mono">{w.defaultLocale}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <div>
                  <Button variant="secondary" size="sm" onClick={() => setWorkspaceFor(o)}>
                    <Plus aria-hidden="true" /> New workspace
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <CreateOrganisationDialog open={creatingOrg} onOpenChange={setCreatingOrg} />
      {workspaceFor ? <CreateWorkspaceDialog organisation={workspaceFor} onClose={() => setWorkspaceFor(null)} /> : null}
    </div>
  );
}
