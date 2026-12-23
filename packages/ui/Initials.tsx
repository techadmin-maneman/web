// A person's initials in a square, before their name where a page is theirs, or small before it in a list: "RM" for
// Rohit Malhotra; "#" where a number stands in a name's place. It says nothing the name beside it does not, so a screen
// reader passes over it. What is no person has its icon there instead: a flow of messages.

import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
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

/** The same square with an icon in it, from @maneman/brand/action-icons. */
export function IconMark({ d }: { readonly d: string }) {
  return (
    <span className={styles.initials} aria-hidden="true">
      <Icon d={d} size="md" />
    </span>
  );
}
