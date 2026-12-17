import { ERROR_STATUS, type ErrorCode, type ErrorDetail } from "@learnapy/content-contracts";
import type { z } from "zod";

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = "AppError";
    this.status = ERROR_STATUS[code];
  }
}

export const unauthenticated = (message = "Authentication required") => new AppError("UNAUTHENTICATED", message);
export const forbidden = (message = "You do not have permission to perform this action") => new AppError("FORBIDDEN", message);
export const notFound = (message = "Resource not found") => new AppError("NOT_FOUND", message);
export const conflict = (message: string) => new AppError("CONFLICT", message);

export function validationError(error: z.ZodError, prefix?: string): AppError {
  const details = error.issues.map((issue) => ({
    path: [prefix, ...issue.path.map(String)].filter(Boolean).join("."),
    message: issue.message,
  }));
  return new AppError("VALIDATION_FAILED", "Request validation failed", details);
}

/** Parse untrusted input with a Zod schema or throw a 400 VALIDATION_FAILED. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown, location: "body" | "params" | "query"): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw validationError(result.error, location);
  return result.data;
}
