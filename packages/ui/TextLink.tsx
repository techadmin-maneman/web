// Underlined words that go to another page, among other words or on a line of their own; whatever is pressed to do
// something is a button (./Button.tsx). A link is navy, muted beside a row's figures, or light on navy. One that opens
// a new tab ends in the arrow out of a page and says so aloud.
//
//   <TextLink to="/visits">{copy.allVisits}</TextLink>
//   <TextLink href={legal.terms} newTab>{copy.terms}</TextLink>
//
// `TextButton` is a record's name in a list, or a piece of content, that opens it, and nothing else; the site's wait to be
// drawn again.

import { ARROW_OUT } from "@maneman/brand/icons";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, Ref } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { followLink } from "./router.tsx";
import { typeLook } from "./type.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { NEW_TAB } from "./words.ts";
import styles from "./text-link.module.css";

export type TextTone = "plain" | "muted" | "onNavy";

interface Look {
  readonly tone?: TextTone;
  /** As tall as a table row allows, where it sits in one. */
  readonly compact?: boolean;
  /** In a sentence: the line's own height. */
  readonly inline?: boolean;
  /** A way about the site, in its header or footer: in its place's own words, underlined only when pointed at. */
  readonly quiet?: boolean;
  /** A row or a card that is one link: as wide as its place, with no line of its own, and drawn by what it holds. */
  readonly block?: boolean;
  /**
   * As high as its words, so the room about it is measured from them, and pressed in a finger's height about them; a
   * `figure`, as short as one digit, in a finger's width too.
   */
  readonly tight?: boolean | "figure";
  readonly className?: string | undefined;
}

export const textLinkLook = ({
  tone = "plain",
  compact = false,
  inline = false,
  quiet = false,
  block = false,
  tight = false,
  className,
}: Look = {}): string =>
  classes(
    styles.words,
    styles[tone],
    compact && typeLook("body", styles.compact),
    inline && styles.inline,
    quiet && styles.quiet,
    block && styles.block,
    tight !== false && styles.tight,
    tight === "figure" && styles.figure,
    className,
  );

type LinkProps = Look &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "target" | "rel"> & {
    /** A page of the app, gone to in place; `href` for anywhere else. */
    readonly to?: string;
    /** Opened beside the app, as a document or a payment page is. */
    readonly newTab?: boolean;
    readonly ref?: Ref<HTMLAnchorElement>;
  };

export function TextLink({
  tone,
  compact,
  inline,
  quiet,
  block,
  tight,
  className,
  to,
  newTab = false,
  children,
  ...rest
}: LinkProps) {
  const beside = newTab ? { target: "_blank", rel: "noopener noreferrer" } : { rel: "noopener" };
  const goes =
    to === undefined
      ? beside
      : {
          href: to,
          onClick: (event: MouseEvent) => {
            followLink(event, to);
          },
        };
  const name = rest["aria-label"];
  return (
    <a
      {...rest}
      {...goes}
      aria-label={newTab && name !== undefined ? `${name}, ${NEW_TAB}` : name}
      className={textLinkLook({ tone, compact, inline, quiet, block, tight, className })}
    >
      {children}
      {newTab && (
        <span className={styles.out}>
          {/* Joined to the last word, so it never starts a line alone. */}
          <span className={styles.mark}>
            {"\u2060"}
            <Icon d={ARROW_OUT} size="xs" />
          </span>
          <VisuallyHidden>{`, ${NEW_TAB}`}</VisuallyHidden>
        </span>
      )}
    </a>
  );
}

type ButtonProps = Omit<Look, "block"> &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
    /** Working on what the tap asked for: said to a screen reader, and a second tap does nothing. */
    readonly busy?: boolean;
    readonly ref?: Ref<HTMLButtonElement>;
  };

export function TextButton({
  tone,
  compact,
  inline,
  quiet,
  tight,
  className,
  busy = false,
  type = "button",
  onClick,
  ...rest
}: ButtonProps) {
  const click = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button
      {...rest}
      type={type}
      className={textLinkLook({ tone, compact, inline, quiet, tight, className })}
      aria-busy={busy ? true : undefined}
      onClick={click}
    />
  );
}
