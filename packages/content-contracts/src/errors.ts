import { z } from "zod";

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "EMAIL_NOT_VERIFIED",
  "NO_ACCESS",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION_FAILED",
  "CONFLICT",
  "TASK_TYPE_NOT_REGISTERED",
  "PAYLOAD_TOO_LARGE",
  "INTERNAL",
  "NOT_READY",
  "SOURCE_ACCESS_NOT_PERMITTED",
  "UNRESOLVED_CHANGES",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  EMAIL_NOT_VERIFIED: 403,
  NO_ACCESS: 403,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  CONFLICT: 409,
  TASK_TYPE_NOT_REGISTERED: 404,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL: 500,
  NOT_READY: 503,
  SOURCE_ACCESS_NOT_PERMITTED: 409,
  UNRESOLVED_CHANGES: 409,
};

export const errorDetailSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type ErrorDetail = z.infer<typeof errorDetailSchema>;

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    correlationId: z.string(),
    details: z.array(errorDetailSchema).optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
