// A person's initials in a circle, before their name where a page is theirs, or small before it in a list: "RM" for
// Rohit Malhotra; "#" where a number stands in a name's place. It says nothing the name beside it does not, so a screen
// reader passes over it. What is no person has its icon there instead, in a square: a flow of messages; or, where it is a
// visit to come, its day, which is read out.

import { dayMonth } from "@maneman/web-kit/dates";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./initials.module.css";

/** The first letters of the first two words of a name, or the first two letters of a name of one word; "#" for none. */
export function initialsOf(name: string): string {
  if (!/\p{L}/u.test(name)) return "#";
  const [first = "", second = ""] = name.trim().split(/\s+/);
  return (second === "" ? first.slice(0, 2) : `${first.slice(0, 1)}${second.slice(0, 1)}`).toUpperCase();
}

export function Initials({ name, small = false }: { readonly name: string; readonly small?: boolean }) {
  return (
    <span className={classes(styles.initials, small && styles.small)} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}

type LeadMarkProps =
  | { /** From @maneman/brand/action-icons. */ readonly icon: string; readonly day?: never }
  | {
      /** Its date, "2026-12-28": the month over the day, on the strong ground. */ readonly day: string;
      readonly icon?: never;
    };

export function LeadMark({ icon, day }: LeadMarkProps) {
  if (day !== undefined) {
    const [date, month] = dayMonth(day).split(" ");
    return (
      <span className={styles.day}>
        <span className={typeLook("caption", styles.month)}>{month}</span>
        <span className={typeLook("section", styles.date)}>{date}</span>
      </span>
    );
  }
  return (
    <span className={styles.lead} aria-hidden="true">
      <Icon d={icon} size="md" />
    </span>
  );
}
