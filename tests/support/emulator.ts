import { SEED_PASSWORD, SEED_PROJECT_ID } from "../../scripts/seed/data.js";

export function authEmulatorHost(): string {
  return process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
}

/** Sign in against the Auth emulator REST API and return a Firebase ID token. */
export async function signIn(email: string, password = SEED_PASSWORD): Promise<string> {
  const res = await fetch(
    `http://${authEmulatorHost()}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const body = (await res.json()) as { idToken?: string; error?: { message: string } };
  if (!body.idToken) throw new Error(`Emulator sign-in failed for ${email}: ${body.error?.message}`);
  return body.idToken;
}

/** An unsigned token whose audience is a different project (must be rejected). */
export function foreignProjectToken(): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return [
    b64({ alg: "none", typ: "JWT" }),
    b64({
      iss: "https://securetoken.google.com/demo-some-other-project",
      aud: "demo-some-other-project",
      auth_time: now,
      user_id: "seed-admin",
      sub: "seed-admin",
      iat: now,
      exp: now + 3600,
      email: "admin@learnapy.test",
      email_verified: true,
      firebase: { identities: {}, sign_in_provider: "password" },
    }),
    "",
  ].join(".");
}

export const PROJECT_ID = SEED_PROJECT_ID;
