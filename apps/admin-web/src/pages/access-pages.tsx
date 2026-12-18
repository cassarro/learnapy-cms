import { useState } from "react";
import { useNavigate } from "react-router";
import { LogOut, MailCheck } from "lucide-react";
import { Alert, Button, toast } from "@learnapy/ui";
import { useAuth } from "../auth/auth-context";
import { AuthLayout } from "./auth-layout";

function SignOutButton() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        await signOut();
        navigate("/sign-in", { replace: true });
      }}
    >
      <LogOut aria-hidden="true" /> Sign out
    </Button>
  );
}

export function NoAccessPage() {
  const { user } = useAuth();
  return (
    <AuthLayout title="No access yet" mascot="worried" description={`Signed in as ${user?.email ?? "unknown"}`}>
      <div className="grid gap-4">
        <Alert variant="warning" title="Your account has not been granted access to Content Studio">
          Content Studio access is managed separately from the Learnapy Learning App. Ask a Platform Administrator or your workspace's
          Curriculum Manager to add you to a workspace.
        </Alert>
        <SignOutButton />
      </div>
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const { user, resendVerification } = useAuth();
  const [sending, setSending] = useState(false);
  return (
    <AuthLayout title="Verify your email" mascot="encouraging" description={`Signed in as ${user?.email ?? "unknown"}`}>
      <div className="grid gap-4">
        <Alert variant="warning" title="Email address not verified">
          For security, Content Studio requires a verified email address. Open the verification link we sent you, then sign in again.
        </Alert>
        <Button
          loading={sending}
          onClick={async () => {
            setSending(true);
            try {
              await resendVerification();
              toast.success("Verification email sent");
            } catch {
              toast.error("Could not send the verification email. Try again later.");
            } finally {
              setSending(false);
            }
          }}
        >
          <MailCheck aria-hidden="true" /> Resend verification email
        </Button>
        <SignOutButton />
      </div>
    </AuthLayout>
  );
}
