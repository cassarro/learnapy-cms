import type { Request, RequestHandler } from "express";
import { AppError, asyncHandler, unauthenticated } from "@learnapy/server-core";
import type { AppDeps, AuthenticatedPrincipal } from "../context.js";

const BEARER = /^Bearer ([A-Za-z0-9._-]{20,4096})$/;

/** Verifies the Firebase ID token and resolves the CMS principal. Every /v1 route sits behind this. */
export function authenticate(deps: Pick<AppDeps, "verifier" | "repo" | "config">): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const match = BEARER.exec(req.get("authorization") ?? "");
    if (!match?.[1]) throw unauthenticated("Missing or malformed bearer token");

    let identity;
    try {
      identity = await deps.verifier.verify(match[1]);
    } catch (err) {
      req.log.info({ reason: (err as { code?: string }).code ?? "invalid" }, "token rejected");
      throw unauthenticated("Invalid, expired or revoked token");
    }
    if (deps.config.REQUIRE_EMAIL_VERIFIED && !identity.emailVerified) {
      throw new AppError("EMAIL_NOT_VERIFIED", "Verify your email address before using Content Studio");
    }
    const [isPlatformAdmin, platformRoles] = await Promise.all([deps.repo.isPlatformAdmin(identity.uid), deps.repo.getPlatformRoles(identity.uid)]);
    req.principal = { uid: identity.uid, email: identity.email, isPlatformAdmin, platformRoles, identity };
    req.log = req.log.child({ uid: identity.uid });
    next();
  });
}

export function requirePrincipal(req: Request): AuthenticatedPrincipal {
  if (!req.principal) throw unauthenticated();
  return req.principal;
}
