// A page whose thing the API does not have for this client: a visit or a payment that is not theirs, or no
// longer exists. Trying again would change nothing, so the page says so and offers the way back.

import { buttonLook } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { Link } from "@maneman/ui/router";
import { failedLineLook, failedLook } from "@maneman/ui/States";
import { typeLook } from "@maneman/ui/type";
import styles from "./states.module.css";

/** Drawn as a page's failure is (PageFailed), its way back where the retry stands. */
export function NotFound({ message, back, to }: { message: string; back: string; to: string }) {
  return (
    <div className={classes(failedLook, typeLook("body"))} role="alert">
      <p className={failedLineLook}>{message}</p>
      <Link className={buttonLook({ variant: "secondary", size: "small", className: styles.message })} to={to}>
        {back}
      </Link>
    </div>
  );
}
