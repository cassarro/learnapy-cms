import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { CORRELATION_ID_HEADER, type ErrorEnvelope } from "@learnapy/content-contracts";
import { AppError } from "./errors.js";
import type { Logger } from "./logger.js";

declare module "express-serve-static-core" {
  interface Request {
    correlationId: string;
    log: Logger;
  }
}

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/** Accept a well-formed inbound correlation ID, otherwise generate one; echo it on the response. */
export function correlationId(): RequestHandler {
  return (req, res, next) => {
    const inbound = req.get(CORRELATION_ID_HEADER);
    req.correlationId = inbound && CORRELATION_ID_PATTERN.test(inbound) ? inbound : randomUUID();
    res.setHeader(CORRELATION_ID_HEADER, req.correlationId);
    next();
  };
}

/** Per-request child logger with correlation and Cloud Trace fields, plus a completion log line. */
export function requestLogger(logger: Logger, projectId: string): RequestHandler {
  return (req, res, next) => {
    const fields: Record<string, unknown> = { correlationId: req.correlationId };
    const trace = req.get("x-cloud-trace-context")?.split("/")[0];
    if (trace && /^[a-f0-9]{32}$/.test(trace)) {
      fields["logging.googleapis.com/trace"] = `projects/${projectId}/traces/${trace}`;
    }
    req.log = logger.child(fields);
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const latencyMs = Number(process.hrtime.bigint() - start) / 1e6;
      const httpRequest = {
        requestMethod: req.method,
        requestUrl: req.originalUrl.split("?")[0],
        status: res.statusCode,
        latency: `${(latencyMs / 1000).toFixed(3)}s`,
        userAgent: req.get("user-agent"),
      };
      const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
      req.log[level]({ httpRequest }, "request completed");
    });
    next();
  };
}

export function sendError(res: Parameters<RequestHandler>[1], correlationId: string, err: AppError): void {
  const body: ErrorEnvelope = {
    error: { code: err.code, message: err.message, correlationId, ...(err.details ? { details: err.details } : {}) },
  };
  res.status(err.status).json(body);
}

export function notFoundHandler(): RequestHandler {
  return (req, res) => sendError(res, req.correlationId, new AppError("NOT_FOUND", `Route ${req.method} ${req.path} not found`));
}

/** Converts any thrown error into the structured envelope. Never leaks stack traces. */
export function errorHandler(): ErrorRequestHandler {
  return (err: unknown, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof AppError) {
      return sendError(res, req.correlationId, err);
    }
    const e = err as { type?: string; status?: number };
    if (e?.type === "entity.parse.failed") {
      return sendError(res, req.correlationId, new AppError("VALIDATION_FAILED", "Malformed JSON body"));
    }
    if (e?.type === "entity.too.large") {
      return sendError(res, req.correlationId, new AppError("PAYLOAD_TOO_LARGE", "Request body too large"));
    }
    req.log?.error({ err }, "unhandled error");
    return sendError(res, req.correlationId, new AppError("INTERNAL", "An unexpected error occurred"));
  };
}

/** Wraps an async handler so rejections reach the error handler. */
export function asyncHandler(fn: (...args: Parameters<RequestHandler>) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
