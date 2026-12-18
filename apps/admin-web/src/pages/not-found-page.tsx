import { Link } from "react-router";
import { Button, EmptyState } from "@learnapy/ui";
import { Mascot } from "../components/brand";

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-lg p-6 pt-24">
      <EmptyState
        illustration={<Mascot pose="peek" size={110} />}
        title="Page not found"
        description="The page you are looking for does not exist."
        action={
          <Button asChild variant="secondary">
            <Link to="/">Go to dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}
