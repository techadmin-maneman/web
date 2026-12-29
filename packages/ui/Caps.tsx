import type { ReactNode } from "react";
import { typeLook } from "./type.ts";

/** The label's look, for an element Caps does not draw: a legend, a link, a button. */
export const capsLook = (className?: string): string => typeLook("caption", className);

/** A label in the caption style: it names a group or a state, "Your next visit", "Leave". Its place is the caller's class. */
export function Caps({
  as: Tag = "span",
  id,
  className,
  children,
}: {
  as?: "span" | "p" | "h2" | "h3" | "dt" | "th";
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag className={capsLook(className)} id={id}>
      {children}
    </Tag>
  );
}
