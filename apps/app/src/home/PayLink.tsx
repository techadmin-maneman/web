// The one way to pay what is owed by its link: a button as wide as what it stands in, its amount on it, which opens
// Razorpay's page in a new tab and says so to a screen reader.

import { ButtonLink } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import type { Ref } from "react";
import { home } from "../content.ts";
import styles from "./home.module.css";

export function PayLink({
  href,
  ref,
  className,
  children,
}: {
  readonly href: string;
  readonly ref?: Ref<HTMLAnchorElement> | undefined;
  /** Its place, where what it stands in leaves no room above it. */
  readonly className?: string | undefined;
  /** "Pay Rs. 25,000". */
  readonly children: string;
}) {
  return (
    <ButtonLink
      ref={ref}
      variant="primary"
      size="control"
      className={classes(styles.book, className)}
      href={href}
      target="_blank"
      rel="noopener"
    >
      {children}
      <VisuallyHidden>{`, ${home.owed.newTab}`}</VisuallyHidden>
    </ButtonLink>
  );
}
