import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { z } from "zod";
import { MailCheck } from "lucide-react";
import { Alert, Button, Field, Input } from "@learnapy/ui";
import { useAuth } from "../auth/auth-context";
import { AuthLayout } from "./auth-layout";

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = z.email().safeParse(email);
    if (!parsed.success) {
      setError("Enter a valid email address");
      return;
    }
    setError(undefined);
    setSubmitting(true);
    try {
      await requestPasswordReset(parsed.data);
      setSent(true);
    } catch {
      setFormError("We could not send the reset email right now. Please try again shortly.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Reset your password" mascot="encouraging" description="We'll email you a link to choose a new password.">
      {sent ? (
        <div className="grid gap-4">
          <Alert variant="info" title="Check your inbox">
            If an account exists for <strong>{email}</strong>, a password reset link is on its way.
          </Alert>
          <Button asChild variant="secondary">
            <Link to="/sign-in">
              <MailCheck aria-hidden="true" /> Back to sign in
            </Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          {formError ? <Alert variant="danger">{formError}</Alert> : null}
          <Field id="email" label="Email" error={error}>
            {(aria) => <Input {...aria} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}
          </Field>
          <Button type="submit" size="lg" loading={submitting}>
            Send reset link
          </Button>
          <Link to="/sign-in" className="mx-auto rounded-sm text-sm font-bold text-link hover:underline">
            Back to sign in
          </Link>
        </form>
      )}
    </AuthLayout>
  );
}
