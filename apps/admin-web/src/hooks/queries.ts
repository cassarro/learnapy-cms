import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AddMemberRequest,
  AuditEventsResponse,
  CreateOrganisationRequest,
  CreateWorkspaceRequest,
  MemberResponse,
  MembersResponse,
  OrganisationsResponse,
  UpdateMemberRequest,
} from "@learnapy/content-contracts";
import { useAuth } from "../auth/auth-context";

const enc = encodeURIComponent;

export function useMembers(workspaceId: string, enabled = true) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ["members", workspaceId],
    queryFn: () => api.get<MembersResponse>(`/v1/workspaces/${enc(workspaceId)}/members`),
    enabled,
  });
}

export function useMemberMutations(workspaceId: string) {
  const { api } = useAuth();
  const qc = useQueryClient();
  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ["members", workspaceId] }), qc.invalidateQueries({ queryKey: ["audit", workspaceId] })]);
  return {
    add: useMutation({
      mutationFn: (input: AddMemberRequest) => api.post<MemberResponse>(`/v1/workspaces/${enc(workspaceId)}/members`, input),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ uid, ...input }: UpdateMemberRequest & { uid: string }) =>
        api.put<MemberResponse>(`/v1/workspaces/${enc(workspaceId)}/members/${enc(uid)}`, input),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (uid: string) => api.delete(`/v1/workspaces/${enc(workspaceId)}/members/${enc(uid)}`),
      onSuccess: invalidate,
    }),
  };
}

export function useAuditEvents(workspaceId: string, pageSize = 25, enabled = true) {
  const { api } = useAuth();
  return useInfiniteQuery({
    queryKey: ["audit", workspaceId, pageSize],
    queryFn: ({ pageParam }) =>
      api.get<AuditEventsResponse>(
        `/v1/workspaces/${enc(workspaceId)}/audit-events?limit=${pageSize}${pageParam ? `&cursor=${enc(pageParam)}` : ""}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

export function useOrganisations() {
  const { api } = useAuth();
  return useQuery({
    queryKey: ["platform", "organisations"],
    queryFn: () => api.get<OrganisationsResponse>("/v1/platform/organisations"),
  });
}

export function usePlatformMutations() {
  const { api } = useAuth();
  const qc = useQueryClient();
  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ["platform"] }), qc.invalidateQueries({ queryKey: ["me"] })]);
  return {
    createOrganisation: useMutation({
      mutationFn: (input: CreateOrganisationRequest) => api.post("/v1/platform/organisations", input),
      onSuccess: invalidate,
    }),
    createWorkspace: useMutation({
      mutationFn: ({ organisationId, ...input }: CreateWorkspaceRequest & { organisationId: string }) =>
        api.post(`/v1/platform/organisations/${enc(organisationId)}/workspaces`, input),
      onSuccess: invalidate,
    }),
  };
}
