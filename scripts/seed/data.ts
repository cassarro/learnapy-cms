import type { PlatformRole, ScopeType, WorkspaceRole } from "@learnapy/domain";

/**
 * Synthetic seed data for the local emulators ONLY. No real people, schools or
 * learners. The password is a published local-development value and is
 * meaningless outside the Auth emulator.
 */
export const SEED_PROJECT_ID = "demo-learnapy-cms";
export const SEED_PASSWORD = "Studio-Local-Only-1";

export interface SeedUser {
  key: string;
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  platformAdmin?: boolean;
  /** Curriculum roles (platformRoles/{uid}); platform_admin is granted only via platformAdmins. */
  platformRoles?: Exclude<PlatformRole, "platform_admin">[];
  memberships: { scopeType: ScopeType; scopeId: string; organisationId: string; roles: WorkspaceRole[] }[];
}

export const SEED_ORGANISATIONS = [
  { id: "org-synthetic-demo", name: "Synthetic Demo Organisation", slug: "synthetic-demo", countryCode: "MT" },
  { id: "org-synthetic-other", name: "Second Synthetic Organisation", slug: "synthetic-other", countryCode: null },
] as const;

export const SEED_WORKSPACES = [
  {
    id: "ws-primary-maths",
    organisationId: "org-synthetic-demo",
    name: "Primary Mathematics (Synthetic)",
    slug: "primary-mathematics",
    description: "Synthetic workspace for local development. Contains no real curriculum content.",
    defaultLocale: "en-MT",
  },
  {
    id: "ws-primary-science",
    organisationId: "org-synthetic-demo",
    name: "Primary Science (Synthetic)",
    slug: "primary-science",
    description: "Second synthetic workspace in the same organisation.",
    defaultLocale: "en-MT",
  },
  {
    id: "ws-other-org",
    organisationId: "org-synthetic-other",
    name: "Other Organisation Workspace (Synthetic)",
    slug: "other-workspace",
    description: "Belongs to a different organisation; used to verify tenant isolation.",
    defaultLocale: "en-GB",
  },
] as const;

const MATHS = { scopeType: "workspace" as const, scopeId: "ws-primary-maths", organisationId: "org-synthetic-demo" };

export const SEED_USERS: SeedUser[] = [
  { key: "admin", uid: "seed-admin", email: "admin@learnapy.test", displayName: "Avery Admin", emailVerified: true, platformAdmin: true, memberships: [] },
  { key: "manager", uid: "seed-manager", email: "manager@learnapy.test", displayName: "Morgan Manager", emailVerified: true, memberships: [{ ...MATHS, roles: ["curriculum_manager"] }] },
  { key: "creator", uid: "seed-creator", email: "creator@learnapy.test", displayName: "Casey Creator", emailVerified: true, memberships: [{ ...MATHS, roles: ["content_creator"] }] },
  { key: "educator", uid: "seed-educator", email: "educator@learnapy.test", displayName: "Eden Educator", emailVerified: true, memberships: [{ ...MATHS, roles: ["educator"] }] },
  { key: "reviewer", uid: "seed-reviewer", email: "reviewer@learnapy.test", displayName: "Riley Reviewer", emailVerified: true, memberships: [{ ...MATHS, roles: ["content_reviewer"] }] },
  {
    key: "publisher",
    uid: "seed-publisher",
    email: "publisher@learnapy.test",
    displayName: "Parker Publisher",
    emailVerified: true,
    memberships: [{ scopeType: "organisation", scopeId: "org-synthetic-demo", organisationId: "org-synthetic-demo", roles: ["publisher"] }],
  },
  { key: "curriculum", uid: "seed-curriculum-admin", email: "curriculum@learnapy.test", displayName: "Charlie Curriculum", emailVerified: true, platformRoles: ["curriculum_admin"], memberships: [] },
  { key: "curriculumreviewer", uid: "seed-curriculum-reviewer", email: "curriculum-reviewer@learnapy.test", displayName: "Corin Curriculum-Reviewer", emailVerified: true, platformRoles: ["curriculum_reviewer"], memberships: [] },
  {
    key: "orgadmin",
    uid: "seed-orgadmin",
    email: "orgadmin@learnapy.test",
    displayName: "Olive Org-Admin",
    emailVerified: true,
    memberships: [{ scopeType: "organisation", scopeId: "org-synthetic-demo", organisationId: "org-synthetic-demo", roles: ["organisation_admin"] }],
  },
  { key: "viewer", uid: "seed-viewer", email: "viewer@learnapy.test", displayName: "Vic Viewer", emailVerified: true, memberships: [{ ...MATHS, roles: ["viewer"] }] },
  { key: "noaccess", uid: "seed-noaccess", email: "noaccess@learnapy.test", displayName: "Nico No-Access", emailVerified: true, memberships: [] },
  { key: "unverified", uid: "seed-unverified", email: "unverified@learnapy.test", displayName: "Uma Unverified", emailVerified: false, memberships: [{ ...MATHS, roles: ["content_creator"] }] },
];

export function seedUser(key: string): SeedUser {
  const user = SEED_USERS.find((u) => u.key === key);
  if (!user) throw new Error(`Unknown seed user ${key}`);
  return user;
}

/** Which official curricula each synthetic workspace has selected. */
export const SEED_CURRICULUM_LINKS: Record<string, string[]> = {
  "ws-primary-maths": ["mt-lof--mathematics--years-7-8", "mt-lof--maltese--years-7-8"],
  "ws-primary-science": ["mt-lof--science--years-7-8"],
};
