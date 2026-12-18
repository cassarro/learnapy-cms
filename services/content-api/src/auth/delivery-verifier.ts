import { timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";

export interface DeliveryCaller {
  principal: string;
  via: "oidc" | "dev-token";
}

export interface DeliveryVerifier {
  /** Resolves the calling service or rejects. */
  verify(bearer: string): Promise<DeliveryCaller>;
}

export interface DeliveryVerifierOptions {
  audience: string | null;
  allowedServiceAccounts: string[];
  /** Local/test only; config validation refuses it elsewhere. */
  devToken: string | null;
}

function equalStrings(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Server-to-server authentication for the Delivery API: a Google-signed OIDC token
 * for the configured audience, issued to an allow-listed service account.
 */
export function deliveryVerifier(opts: DeliveryVerifierOptions): DeliveryVerifier {
  const client = new OAuth2Client();
  return {
    async verify(bearer) {
      if (opts.devToken && equalStrings(bearer, opts.devToken)) return { principal: "dev-token", via: "dev-token" };
      if (!opts.audience || opts.allowedServiceAccounts.length === 0) throw new Error("Delivery API OIDC is not configured");
      const ticket = await client.verifyIdToken({ idToken: bearer, audience: opts.audience });
      const payload = ticket.getPayload();
      const email = payload?.email?.toLowerCase();
      if (!email || payload?.email_verified !== true || !opts.allowedServiceAccounts.includes(email)) throw new Error("Caller is not an allowed service account");
      return { principal: email, via: "oidc" };
    },
  };
}
