// The one button on every surface, and a link drawn as it. A look is a variant, which is its colours, and a size, which
// each app sets for itself (./base.css). A screen's own class places the button -- its margin, its width -- and never
// colours it: that would erase the button's states (./README.md).
//
// In the console a button that names an icon is that icon, its words its name and its tip (./ActionTips.tsx). The main
// button, the gold one, one that cannot be undone and any given `words` are drawn in their words, with no icon; one
// given `words={false}`, a chat's Send, is its icon though it is the main one.
// Elsewhere every button shows its words, its icon before them.

import type { IconSize } from "@maneman/brand/icons";
import {
  useContext,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { IconActions, textOf, useWaits } from "./icon-actions.ts";
import { followLink } from "./router.tsx";
import { Spinner } from "./Spinner.tsx";
import { useLate } from "./useLate.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import styles from "./button.module.css";

export const BUTTON_VARIANTS = [
  /** The one main act of a page or a drawer: navy, with white words. */
  "primary",
  /** Any other act: a quiet fill, or, with the danger tone, the same in red words. */
  "secondary",
  /** The main act on navy: gold, with navy words. */
  "gold",
  /** Any other act on navy: clear, with a white edge and white words. */
  "onNavy",
  /** The last press of what cannot be undone, as deleting, erasing or refunding: red, with white words. */
  "destructive",
] as const;

export type ButtonVariant = (typeof BUTTON_VARIANTS)[number];

/** The page's main button, any other, and a small one in a row or a card, such as "Try again". */
export type ButtonSize = "action" | "control" | "small";

/** Drawn in their words in the console too, where every other button is its icon. */
const IN_WORDS: ReadonlySet<ButtonVariant> = new Set(["primary", "gold", "destructive"]);

interface Look {
  readonly variant: ButtonVariant;
  readonly size?: ButtonSize;
  /** What it does takes something away: red words, on a secondary button alone. */
  readonly tone?: "danger" | undefined;
  /** On now, as a mark that was set or filters in use: filled, on a secondary button alone, and still its icon. */
  readonly chosen?: boolean | undefined;
  /** Its icon alone, a square of its size's height: an act in the console. */
  readonly iconOnly?: boolean;
  /** Among a row's words, sitting in their line rather than on one of its own. */
  readonly inRow?: boolean;
  readonly className?: string | undefined;
}

interface Content {
  /**
   * An icon before the words, from @maneman/brand/icons: the site's sending mark, say. Given as a path rather than as a
   * child, so the site, which compiles with Preact's own types, can draw one.
   */
  readonly icon?: string | undefined;
  readonly iconSize?: IconSize;
  /**
   * Drawn in its words in the console too, for an act no icon says; false for a main act that is its icon there, as a
   * chat's Send is, beside what is typed.
   */
  readonly words?: boolean | undefined;
}

/** A button's classes, for a link the app draws with its own link component, as an in-app link drawn as a button. */
export function buttonLook({
  variant,
  size = "control",
  tone,
  chosen = false,
  iconOnly = false,
  inRow = false,
  className,
}: Look) {
  return classes(
    styles.button,
    styles[variant],
    styles[size],
    tone === "danger" && styles.danger,
    chosen && styles.chosen,
    iconOnly && styles.iconOnly,
    inRow && styles.inRow,
    className,
  );
}

/** Whether a button is drawn as its icon, and whether its icon is drawn at all. */
function useDrawn(variant: ButtonVariant, icon: string | undefined, words = IN_WORDS.has(variant)) {
  const inConsole = useContext(IconActions);
  return {
    inConsole,
    iconOnly: inConsole && icon !== undefined && !words,
    icon: inConsole && words ? undefined : icon,
  };
}

/** Words alone, in a box that lets one longer than the button break; anything else as it is, set apart by the button's gap. */
function inBox(children: ReactNode): ReactNode {
  const parts: readonly unknown[] = Array.isArray(children) ? children : [children];
  const wordsAlone = parts.every((part) => typeof part === "string" || typeof part === "number");
  return wordsAlone ? <span className={styles.words}>{children}</span> : children;
}

/**
 * A button that can be busy: its spinner before its busy words, or before its own. The words not showing hold their
 * room in the same cell, so the button is as wide as the longer of the two from the start and never moves. One whose row
 * sets its width keeps none for the spinner: busy, its words wrap within the width it has.
 */
function BusyWords(props: {
  readonly late: boolean;
  readonly inPair: boolean;
  readonly icon: ReactNode;
  readonly busyLabel: ReactNode;
  readonly children: ReactNode;
}) {
  const { late, icon, busyLabel = props.children, children } = props;
  const other = late ? children : busyLabel;
  return (
    <span className={classes(styles.cell, props.inPair && styles.inPair)}>
      <span className={classes(styles.shown, late && styles.late)}>
        {late ? <Spinner size="sm" atOnce /> : icon}
        <span className={styles.words}>{late ? busyLabel : children}</span>
      </span>
      <span
        className={classes(styles.room, (late ? icon !== undefined : true) && styles.marked)}
        data-words={textOf(other)}
        aria-hidden="true"
      />
    </span>
  );
}

export type ButtonProps = Look &
  Content &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
    /** Working on what the press asked for: said to a screen reader at once, and a second press does nothing. */
    readonly busy?: boolean;
    /** Its words while it is busy, "Saving"; its own words where none are given. */
    readonly busyLabel?: ReactNode;
    /** One of two that share a row's width evenly: busy, it wraps its words rather than push the other to a line below. */
    readonly inPair?: boolean;
    /**
     * About to be ready: its screen still arriving, what a button beside it sent on its way (./usePressed.ts), or its
     * own, on the site, whose words and mark say so themselves. A tap is ignored, and a screen reader hears it unavailable, but it is not drawn dim.
     */
    readonly settling?: boolean;
    readonly ref?: Ref<HTMLButtonElement>;
  };

export function Button({
  variant,
  size,
  tone,
  chosen,
  inRow,
  className,
  busy,
  busyLabel,
  inPair = false,
  settling: beside = false,
  words,
  type = "button",
  icon,
  iconSize,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const drawn = useDrawn(variant, icon, words);
  const late = useLate(busy === true);
  const settling = useWaits(rest) || beside;
  // In the console one that cannot act yet stays where the pointer and the keyboard reach it, so its name, and what it
  // waits for, can be read: unavailable to a screen reader, and doing nothing on a tap.
  const waiting = drawn.inConsole && rest.disabled === true;
  const click = (event: MouseEvent<HTMLButtonElement>) => {
    // Cancelled, a busy submit button does not send its form again.
    if (busy === true || settling || waiting) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  const said = late ? (busyLabel ?? children) : children;
  // One in its words has no tip of its own, but for what it waits for.
  const waitsFor = waiting ? "" : undefined;
  const tip = drawn.iconOnly ? (rest["aria-label"] ?? textOf(said)) : waitsFor;
  const mark = drawn.icon === undefined ? undefined : <Icon d={drawn.icon} size={iconSize ?? "sm"} />;
  const own = (
    <>
      {mark}
      {inBox(children)}
    </>
  );
  const inWords =
    busy === undefined ? (
      own
    ) : (
      <BusyWords late={late} inPair={inPair} icon={mark} busyLabel={busyLabel}>
        {children}
      </BusyWords>
    );
  return (
    <button
      {...rest}
      type={type}
      disabled={waiting ? undefined : rest.disabled}
      className={classes(
        buttonLook({ variant, size, tone, chosen, iconOnly: drawn.iconOnly, inRow, className }),
        inPair && styles.ofPair,
      )}
      aria-busy={busy === true ? true : undefined}
      data-tip={tip}
      {...(waiting ? { "aria-disabled": true } : {})}
      {...(settling ? { "aria-disabled": true, "data-settling": true } : {})}
      onClick={click}
    >
      {drawn.iconOnly ? (
        <>
          {late ? <Spinner size="sm" atOnce /> : mark}
          <VisuallyHidden>{said}</VisuallyHidden>
        </>
      ) : (
        inWords
      )}
    </button>
  );
}

/**
 * An action inside a table row, beside the row's words: small and quiet. `beside`
 * sets it off from the words before it on the same line.
 */
export function RowButton({
  beside = false,
  className,
  ...props
}: Omit<ButtonProps, "variant" | "size"> & { readonly beside?: boolean }) {
  return (
    <Button {...props} variant="secondary" size="small" inRow className={classes(beside && styles.beside, className)} />
  );
}

type ButtonLinkProps = Look &
  Content &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className"> & {
    /** A page of the app, gone to in place; `href` for anywhere else. */
    readonly to?: string;
    /** What it goes to is not ready yet: drawn and said as a busy button is, and a press goes nowhere. */
    readonly busy?: boolean;
    readonly ref?: Ref<HTMLAnchorElement>;
  };

/**
 * A link that waits, or is off, has no address, so neither a middle click nor the link's menu opens one. It is still said
 * as a link, unavailable, and keeps the keyboard.
 */
const NOWHERE = {
  href: undefined,
  role: "link",
  tabIndex: 0,
  "aria-disabled": true,
  onClick: (event: MouseEvent) => {
    event.preventDefault();
  },
} as const;

/** A link that looks like a button: somewhere to go, such as WhatsApp or a document, rather than something to do. */
export function ButtonLink({
  variant,
  size,
  tone,
  inRow,
  className,
  words,
  icon,
  iconSize,
  to,
  busy,
  children,
  ...rest
}: ButtonLinkProps) {
  const drawn = useDrawn(variant, icon, words);
  const late = useLate(busy === true);
  const mark = drawn.icon === undefined ? undefined : <Icon d={drawn.icon} size={iconSize ?? "sm"} />;
  const inApp =
    to === undefined
      ? {}
      : {
          href: to,
          onClick: (event: MouseEvent) => {
            followLink(event, to);
          },
        };
  return (
    <a
      {...rest}
      {...inApp}
      {...(busy === true || rest["aria-disabled"] === true ? NOWHERE : {})}
      {...(busy === true ? { "aria-busy": true, "data-settling": true } : {})}
      className={buttonLook({ variant, size, tone, iconOnly: drawn.iconOnly, inRow, className })}
      data-tip={drawn.iconOnly ? (rest["aria-label"] ?? textOf(children)) : undefined}
    >
      {busy !== undefined && !drawn.iconOnly ? (
        <BusyWords late={late} inPair={false} icon={mark} busyLabel={undefined}>
          {children}
        </BusyWords>
      ) : (
        <>
          {mark}
          {drawn.iconOnly ? <VisuallyHidden>{children}</VisuallyHidden> : inBox(children)}
        </>
      )}
    </a>
  );
}
