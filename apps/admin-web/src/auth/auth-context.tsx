import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  onIdTokenChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from "firebase/auth";
import { useQueryClient } from "@tanstack/react-query";
import { createApiClient, type ApiClient } from "../lib/api";

export interface AuthState {
  status: "loading" | "signed-in" | "signed-out";
  user: User | null;
  api: ApiClient;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  resendVerification(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ auth, apiBaseUrl, children }: { auth: Auth; apiBaseUrl: string; children: ReactNode }) {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const queryClient = useQueryClient();

  useEffect(
    () =>
      onIdTokenChanged(auth, (next) => {
        setUser(next);
        setStatus(next ? "signed-in" : "signed-out");
      }),
    [auth],
  );

  const value = useMemo<AuthState>(() => {
    const api = createApiClient(apiBaseUrl, async (forceRefresh) => (auth.currentUser ? auth.currentUser.getIdToken(forceRefresh) : null));
    return {
      status,
      user,
      api,
      async signIn(email, password) {
        queryClient.clear();
        await signInWithEmailAndPassword(auth, email, password);
      },
      async signOut() {
        await firebaseSignOut(auth);
        queryClient.clear();
      },
      async requestPasswordReset(email) {
        try {
          await sendPasswordResetEmail(auth, email);
        } catch (err) {
          // Do not reveal whether an account exists.
          if ((err as { code?: string }).code !== "auth/user-not-found") throw err;
        }
      },
      async resendVerification() {
        if (auth.currentUser) await sendEmailVerification(auth.currentUser);
      },
    };
  }, [auth, apiBaseUrl, status, user, queryClient]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string }).code ?? "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return "The email or password is incorrect.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again, or reset your password.";
    case "auth/user-disabled":
      return "This account has been disabled. Contact your administrator.";
    case "auth/network-request-failed":
      return "Unable to reach the sign-in service. Check your connection.";
    default:
      return "Sign-in failed. Please try again.";
  }
}
