import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { Alert, Button, Field, Input } from "@learnapy/ui";
import { authErrorMessage, useAuth } from "../auth/auth-context";
import { config } from "../config";
import { AuthLayout } from "./auth-layout";

const schema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

/** Only allow same-app relative redirects to prevent open redirects. */
export function safeRedirect(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

export function SignInPage() {
  const { signIn, status } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState<Partial<Record<"email" | "password", string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const redirect = safeRedirect(params.get("redirect"));

  if (status === "signed-in" && !submitting) return <Navigate to={redirect} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path[0], i.message])));
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await signIn(parsed.data.email, parsed.data.password);
      navigate(redirect, { replace: true });
    } catch (err) {
      setFormError(authErrorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Sign in" description="Welcome back! Use your Learnapy staff account to continue.">
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        {formError ? <Alert variant="danger">{formError}</Alert> : null}
        <Field id="email" label="Email" error={errors.email}>
          {(aria) => (
            <Input
              {...aria}
              type="email"
              autoComplete="username"
              inputMode="email"
              value={values.email}
              onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
              autoFocus
            />
          )}
        </Field>
        <Field id="password" label="Password" error={errors.password}>
          {(aria) => (
            <Input
              {...aria}
              type="password"
              autoComplete="current-password"
              value={values.password}
              onChange={(e) => setValues((v) => ({ ...v, password: e.target.value }))}
            />
          )}
        </Field>
        <div className="-mt-1 flex justify-end">
          <Link to="/forgot-password" className="rounded-sm text-sm font-bold text-link hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" loading={submitting} className="mt-1 w-full">
          Sign in
        </Button>
        {config?.VITE_FIREBASE_AUTH_EMULATOR_URL ? (
          <p className="rounded-md border-2 border-dashed border-border-strong bg-sunken/60 px-3 py-2 text-center text-xs font-semibold text-muted-foreground">
            Local emulator mode: use the synthetic accounts listed in the README.
          </p>
        ) : null}
      </form>
    </AuthLayout>
  );
}
