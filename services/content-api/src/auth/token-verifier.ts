import type { Auth } from "firebase-admin/auth";

export interface VerifiedIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
}

export interface TokenVerifier {
  /** Resolves the identity for a valid token or rejects. */
  verify(idToken: string): Promise<VerifiedIdentity>;
}

/** Verifies Firebase ID tokens, including revocation and disabled-user checks. */
export function firebaseTokenVerifier(auth: Auth): TokenVerifier {
  return {
    async verify(idToken) {
      const decoded = await auth.verifyIdToken(idToken, true);
      return {
        uid: decoded.uid,
        email: decoded.email ?? null,
        emailVerified: decoded.email_verified === true,
        displayName: typeof decoded["name"] === "string" ? decoded["name"] : null,
      };
    },
  };
}
