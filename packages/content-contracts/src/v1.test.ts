import { describe, expect, it } from "vitest";
import { addMemberRequestSchema, auditEventsQuerySchema, createOrganisationRequestSchema, updateMemberRequestSchema } from "./v1.js";
import { taskEnvelopeSchema } from "./tasks.js";

describe("v1 contracts", () => {
  it("normalises member emails and de-duplicates roles", () => {
    const parsed = addMemberRequestSchema.parse({ email: "Someone@Example.TEST", roles: ["educator", "educator"] });
    expect(parsed).toEqual({ email: "someone@example.test", roles: ["educator"] });
  });

  it("rejects platform_admin as an assignable role", () => {
    expect(updateMemberRequestSchema.safeParse({ roles: ["platform_admin"] }).success).toBe(false);
  });

  it("rejects empty roles and unknown keys", () => {
    expect(updateMemberRequestSchema.safeParse({ roles: [] }).success).toBe(false);
    expect(updateMemberRequestSchema.safeParse({ roles: ["educator"], isAdmin: true }).success).toBe(false);
  });

  it("coerces and bounds the audit query limit", () => {
    expect(auditEventsQuerySchema.parse({ limit: "10" }).limit).toBe(10);
    expect(auditEventsQuerySchema.parse({}).limit).toBe(25);
    expect(auditEventsQuerySchema.safeParse({ limit: "1000" }).success).toBe(false);
  });

  it("validates organisation slugs and country codes", () => {
    expect(createOrganisationRequestSchema.safeParse({ name: "Org", slug: "Bad Slug" }).success).toBe(false);
    expect(createOrganisationRequestSchema.safeParse({ name: "Org", slug: "org", countryCode: "mt" }).success).toBe(false);
    expect(createOrganisationRequestSchema.parse({ name: "Org", slug: "org" }).countryCode).toBeNull();
  });

  it("validates task envelopes", () => {
    expect(
      taskEnvelopeSchema.safeParse({ taskId: "t1", taskType: "ai.generate-draft", workspaceId: "ws1", requestedBy: "u1", payload: {} }).success,
    ).toBe(true);
    expect(taskEnvelopeSchema.safeParse({ taskId: "t1", taskType: "DROP TABLE", workspaceId: "ws1", requestedBy: "u1", payload: {} }).success).toBe(false);
    expect(taskEnvelopeSchema.safeParse({ taskId: "t1", taskType: "curriculum.run-job", workspaceId: null, requestedBy: "u1", payload: {} }).success).toBe(true);
    expect(taskEnvelopeSchema.safeParse({ taskId: "t1", taskType: "ai.generate-draft", requestedBy: "u1", payload: {} }).success).toBe(false);
  });
});
