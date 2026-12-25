// A page whose thing the API does not have for this client: a visit or a payment that is not theirs, or no
// longer exists. Trying again would change nothing, so the page says so and offers the way back.

import { buttonLook } from "@maneman/ui/Button";
import { Link } from "@maneman/ui/router";
import { FailedLine } from "@maneman/ui/States";

/** Drawn as a page's failure is (PageFailed), its way back where the retry stands. */
export function NotFound({ message, back, to }: { message: string; back: string; to: string }) {
  return (
    <FailedLine message={message}>
      <Link className={buttonLook({ variant: "secondary", size: "small" })} to={to}>
        {back}
      </Link>
    </FailedLine>
  );
}
