import { initializeApp, type FirebaseApp } from "firebase/app";
import { browserSessionPersistence, connectAuthEmulator, initializeAuth, type Auth } from "firebase/auth";
import type { WebConfig } from "../config-schema";

let instance: { app: FirebaseApp; auth: Auth } | null = null;

/**
 * Firebase is used for authentication only. The browser has no Firestore or
 * Storage access; all data goes through the content API.
 * Session persistence ends the session when the browser session ends.
 */
export function getFirebase(config: WebConfig): { app: FirebaseApp; auth: Auth } {
  if (instance) return instance;
  const app = initializeApp({
    apiKey: config.VITE_FIREBASE_API_KEY,
    authDomain: config.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: config.VITE_FIREBASE_PROJECT_ID,
    ...(config.VITE_FIREBASE_APP_ID ? { appId: config.VITE_FIREBASE_APP_ID } : {}),
  });
  const auth = initializeAuth(app, { persistence: browserSessionPersistence });
  if (config.VITE_FIREBASE_AUTH_EMULATOR_URL) {
    connectAuthEmulator(auth, config.VITE_FIREBASE_AUTH_EMULATOR_URL, { disableWarnings: true });
  }
  instance = { app, auth };
  return instance;
}
