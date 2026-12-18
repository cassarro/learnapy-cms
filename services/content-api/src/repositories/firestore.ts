import { FieldPath, Timestamp, type CollectionReference, type DocumentData, type DocumentSnapshot, type Firestore } from "firebase-admin/firestore";
import type { Auth } from "firebase-admin/auth";
import { membershipId, type AuditEvent, type PlatformRole, type Membership, type Organisation, type Workspace } from "@learnapy/domain";
import { conflict, notFound } from "@learnapy/server-core";
import type { AuditRecord, AuditRepository, DirectoryUser, MembershipWrite, StudioRepository, UserDirectory } from "./types.js";

export const COLLECTIONS = {
  organisations: "organisations",
  workspaces: "workspaces",
  memberships: "memberships",
  platformAdmins: "platformAdmins",
  platformRoles: "platformRoles",
  auditEvents: "auditEvents",
} as const;

const IN_QUERY_LIMIT = 30;

function iso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string") return value;
  return new Date(0).toISOString();
}

function toOrganisation(snap: DocumentSnapshot): Organisation {
  const d = snap.data() as DocumentData;
  return {
    id: snap.id,
    name: d.name,
    slug: d.slug,
    countryCode: d.countryCode ?? null,
    status: d.status,
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
    createdBy: d.createdBy,
  };
}

function toWorkspace(snap: DocumentSnapshot): Workspace {
  const d = snap.data() as DocumentData;
  return {
    id: snap.id,
    organisationId: d.organisationId,
    name: d.name,
    slug: d.slug,
    description: d.description ?? "",
    defaultLocale: d.defaultLocale,
    status: d.status,
    curriculumWorkspaceIds: d.curriculumWorkspaceIds ?? [],
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
    createdBy: d.createdBy,
  };
}

function toMembership(snap: DocumentSnapshot): Membership {
  const d = snap.data() as DocumentData;
  return {
    id: snap.id,
    uid: d.uid,
    email: d.email,
    displayName: d.displayName ?? null,
    scopeType: d.scopeType,
    scopeId: d.scopeId,
    organisationId: d.organisationId,
    roles: d.roles ?? [],
    status: d.status,
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
    createdBy: d.createdBy,
    updatedBy: d.updatedBy,
  };
}

function toAuditEvent(snap: DocumentSnapshot): AuditEvent {
  const d = snap.data() as DocumentData;
  return {
    id: snap.id,
    occurredAt: iso(d.occurredAt),
    action: d.action,
    outcome: d.outcome,
    actor: d.actor,
    target: d.target,
    organisationId: d.organisationId ?? null,
    workspaceId: d.workspaceId ?? null,
    correlationId: d.correlationId,
    metadata: d.metadata ?? {},
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function firestoreStudioRepository(db: Firestore): StudioRepository {
  const orgs = db.collection(COLLECTIONS.organisations);
  const workspaces = db.collection(COLLECTIONS.workspaces);
  const memberships = db.collection(COLLECTIONS.memberships);

  async function getByIds<T>(collection: CollectionReference, ids: string[], map: (s: DocumentSnapshot) => T) {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const snaps = await db.getAll(...unique.map((id) => collection.doc(id)));
    return snaps.filter((s) => s.exists).map(map);
  }

  return {
    async isPlatformAdmin(uid) {
      return (await db.collection(COLLECTIONS.platformAdmins).doc(uid).get()).exists;
    },
    async getPlatformRoles(uid) {
      const snap = await db.collection(COLLECTIONS.platformRoles).doc(uid).get();
      const roles = (snap.data()?.roles ?? []) as string[];
      // platform_admin is only ever granted through platformAdmins.
      return roles.filter((r): r is PlatformRole => r === "curriculum_admin" || r === "curriculum_reviewer");
    },
    async getOrganisation(id) {
      const snap = await orgs.doc(id).get();
      return snap.exists ? toOrganisation(snap) : null;
    },
    getOrganisations: (ids) => getByIds(orgs, ids, toOrganisation),
    async listOrganisations(limit) {
      return (await orgs.orderBy("name").limit(limit).get()).docs.map(toOrganisation);
    },
    async getWorkspace(id) {
      const snap = await workspaces.doc(id).get();
      return snap.exists ? toWorkspace(snap) : null;
    },
    getWorkspaces: (ids) => getByIds(workspaces, ids, toWorkspace),
    async listWorkspacesForOrganisations(organisationIds) {
      const results = await Promise.all(
        chunk([...new Set(organisationIds)], IN_QUERY_LIMIT).map((ids) => workspaces.where("organisationId", "in", ids).get()),
      );
      return results.flatMap((r) => r.docs.map(toWorkspace));
    },
    async listAllWorkspaces(limit) {
      return (await workspaces.orderBy("name").limit(limit).get()).docs.map(toWorkspace);
    },
    async listActiveMembershipsForUser(uid) {
      const snap = await memberships.where("uid", "==", uid).where("status", "==", "active").get();
      return snap.docs.map(toMembership);
    },
    async listMembershipsForWorkspace(workspaceId, organisationId) {
      const [ws, org] = await Promise.all([
        memberships.where("scopeType", "==", "workspace").where("scopeId", "==", workspaceId).get(),
        memberships.where("scopeType", "==", "organisation").where("scopeId", "==", organisationId).get(),
      ]);
      return [...org.docs, ...ws.docs].map(toMembership).sort((a, b) => a.email.localeCompare(b.email));
    },
    async getWorkspaceMembership(workspaceId, uid) {
      const snap = await memberships.doc(membershipId("workspace", workspaceId, uid)).get();
      return snap.exists ? toMembership(snap) : null;
    },
    async createWorkspaceMembership(input) {
      const ref = memberships.doc(membershipId("workspace", input.workspaceId, input.uid));
      const now = Timestamp.now();
      try {
        await ref.create({
          uid: input.uid,
          email: input.email,
          displayName: input.displayName,
          scopeType: "workspace",
          scopeId: input.workspaceId,
          organisationId: input.organisationId,
          roles: input.roles,
          status: "active",
          createdAt: now,
          updatedAt: now,
          createdBy: input.actorUid,
          updatedBy: input.actorUid,
        });
      } catch (err) {
        if ((err as { code?: number }).code === 6) throw conflict("This user is already a member of the workspace");
        throw err;
      }
      return toMembership(await ref.get());
    },
    async updateWorkspaceMembershipRoles(input: MembershipWrite) {
      const ref = memberships.doc(membershipId("workspace", input.workspaceId, input.uid));
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw notFound("Membership not found");
        tx.update(ref, { roles: input.roles, updatedAt: Timestamp.now(), updatedBy: input.actorUid });
      });
      return toMembership(await ref.get());
    },
    async deleteWorkspaceMembership(workspaceId, uid) {
      const ref = memberships.doc(membershipId("workspace", workspaceId, uid));
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw notFound("Membership not found");
        tx.delete(ref);
      });
    },
    async createOrganisation(input) {
      const ref = orgs.doc();
      await db.runTransaction(async (tx) => {
        const dup = await tx.get(orgs.where("slug", "==", input.slug).limit(1));
        if (!dup.empty) throw conflict(`Organisation slug "${input.slug}" is already in use`);
        const now = Timestamp.now();
        tx.create(ref, { ...input, status: "active", createdAt: now, updatedAt: now });
      });
      return toOrganisation(await ref.get());
    },
    async createWorkspace(input) {
      const ref = workspaces.doc();
      await db.runTransaction(async (tx) => {
        const org = await tx.get(orgs.doc(input.organisationId));
        if (!org.exists) throw notFound("Organisation not found");
        const dup = await tx.get(
          workspaces.where("organisationId", "==", input.organisationId).where("slug", "==", input.slug).limit(1),
        );
        if (!dup.empty) throw conflict(`Workspace slug "${input.slug}" is already in use in this organisation`);
        const now = Timestamp.now();
        tx.create(ref, { ...input, status: "active", createdAt: now, updatedAt: now });
      });
      return toWorkspace(await ref.get());
    },
  };
}

export function firestoreAuditRepository(db: Firestore): AuditRepository {
  const events = db.collection(COLLECTIONS.auditEvents);
  return {
    async record(event: AuditRecord) {
      await events.add({ ...event, metadata: event.metadata ?? {}, occurredAt: Timestamp.now() });
    },
    async listForWorkspace(workspaceId, limit, cursor) {
      let query = events.where("workspaceId", "==", workspaceId).orderBy("occurredAt", "desc").orderBy(FieldPath.documentId(), "desc");
      if (cursor) {
        const cursorSnap = await events.doc(cursor).get();
        if (cursorSnap.exists && cursorSnap.get("workspaceId") === workspaceId) query = query.startAfter(cursorSnap);
      }
      const snap = await query.limit(limit + 1).get();
      const docs = snap.docs.slice(0, limit);
      return {
        events: docs.map(toAuditEvent),
        nextCursor: snap.docs.length > limit ? (docs.at(-1)?.id ?? null) : null,
      };
    },
  };
}

export function firebaseUserDirectory(auth: Auth): UserDirectory {
  return {
    async findByEmail(email): Promise<DirectoryUser | null> {
      try {
        const u = await auth.getUserByEmail(email);
        return { uid: u.uid, email: u.email ?? email, displayName: u.displayName ?? null, disabled: u.disabled };
      } catch (err) {
        if ((err as { code?: string }).code === "auth/user-not-found") return null;
        throw err;
      }
    },
  };
}
