// The apps' buttons, and links drawn as buttons. A look is a variant, which is
// the colours the boards draw it in, and a size, which each app sets for
// itself (./base.css): the client app's primary action is 56 px, the
// technician app's 64. A screen's own class places the button -- its margin,
// its width -- and wins over everything here but an icon's square, so it never
// colours one: that would erase the button's states (./README.md).

import type { IconSize } from "@maneman/brand/icons";
import { useContext, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type MouseEvent, type Ref } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { IconActions, textOf } from "./icon-actions.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import styles from "./button.module.css";

export const BUTTON_VARIANTS = [
  /** The one action on paper: ink, with paper words. */
  "primary",
  /** The client app's one action on ink: paper, with ink words. */
  "light",
  /** The technician app's one action: gold, with ink words. */
  "gold",
  /** Any other action on paper: an ink edge. */
  "outline",
  /** Any other action on ink: a lighter ink edge, with paper words. */
  "outlineOnInk",
  /** The public site's one action on its navy: gold with navy words, a lighter gold under a pointer. */
  "goldOnNavy",
  /** Any other action on the public site's navy: white words, a white edge at 55%, all white under a pointer. */
  "outlineOnNavy",
  /** A quieter action on paper beside the others: edged in the paper's own line, as the profile's and a sheet's Close. */
  "quiet",
  /** An answer on ink that can cost the client: the error's line, with paper words, never the gold. */
  "dangerOnInk",
  /** An action that takes something away that can be put back or made again, on a card: red words on a quiet fill. */
  "danger",
  /** The same said quietly, as the technician's Sign out; drawn as `danger` is while neither has an edge. */
  "dangerQuiet",
  /** One that cannot be undone, as deleting, erasing or refunding: red, with white words. */
  "destructive",
] as const;

export type ButtonVariant = (typeof BUTTON_VARIANTS)[number];

/**
 * The screen's primary action, any other action, and a small one in a row or a card, such as "Try again".
 */
export type ButtonSize = "action" | "control" | "small";

interface Look {
  readonly variant: ButtonVariant;
  readonly size: ButtonSize;
  /** A little narrower than the action beside it, as Cancel beside Save. */
  readonly narrow?: boolean;
  /** Its icon alone, a square of its size's height: an action in the console (./icon-actions.ts). */
  readonly iconOnly?: boolean;
  /** Among a row's words, sitting in their line rather than on one of its own. */
  readonly inRow?: boolean;
  readonly className?: string | undefined;
}

/**
 * An icon before the words, from @maneman/brand/icons: the site's sending mark, say. Given as a path rather than as a
 * child, so the site, which compiles with Preact's own types, can draw one.
 */
interface Leading {
  readonly icon?: string | undefined;
  readonly iconSize?: IconSize;
}

/** A button's classes, for a link the app draws with its own link component, as an in-app link drawn as a button. */
export function buttonLook({
  variant,
  size,
  narrow = false,
  iconOnly = false,
  inRow = false,
  className,
}: Look): string {
  return classes(
    styles.button,
    styles[variant],
    styles[size],
    narrow && styles.narrow,
    iconOnly && styles.iconOnly,
    inRow && styles.inRow,
    className,
  );
}

export type ButtonProps = Look &
  Leading &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
    /** Working on what the tap asked for: drawn dimmed, said to a screen reader, and a second tap does nothing. */
    readonly busy?: boolean;
    /**
     * Its screen still arriving: a tap meant for the screen before is ignored, and a screen reader hears it
     * unavailable, but it is not drawn dim, since it is about to be ready.
     */
    readonly settling?: boolean;
    readonly ref?: Ref<HTMLButtonElement>;
  };

export function Button({
  variant,
  size,
  narrow,
  inRow,
  className,
  busy = false,
  settling = false,
  type = "button",
  icon,
  iconSize,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  // In the console every action is its icon: its words its name, and shown on hover or focus (./ActionTips.tsx).
  const iconOnly = useContext(IconActions) && icon !== undefined;
  // One that cannot act yet stays where the pointer and the keyboard reach it, so its name, and what it waits for,
  // can be read: unavailable to a screen reader, and doing nothing on a tap.
  const waiting = iconOnly && rest.disabled === true;
  const click = (event: MouseEvent<HTMLButtonElement>) => {
    // Cancelled, a busy submit button does not send its form again.
    if (busy || settling || waiting) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button
      {...rest}
      type={type}
      disabled={waiting ? undefined : rest.disabled}
      className={buttonLook({ variant, size, narrow, iconOnly, inRow, className })}
      aria-busy={busy ? true : undefined}
      data-tip={iconOnly ? (rest["aria-label"] ?? textOf(children)) : undefined}
      {...(waiting ? { "aria-disabled": true } : {})}
      {...(settling ? { "aria-disabled": true, "data-settling": true } : {})}
      onClick={click}
    >
      {icon !== undefined && <Icon d={icon} size={iconSize ?? (iconOnly ? "sm" : "xs")} />}
      {iconOnly ? <VisuallyHidden>{children}</VisuallyHidden> : children}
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
    <Button {...props} variant="outline" size="small" inRow className={classes(beside && styles.beside, className)} />
  );
}

type ButtonLinkProps = Look &
  Leading &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className"> & { readonly ref?: Ref<HTMLAnchorElement> };

/** A link that looks like a button: somewhere to go, such as WhatsApp or a document, rather than something to do. */
export function ButtonLink({ variant, size, narrow, className, icon, iconSize, children, ...rest }: ButtonLinkProps) {
  const iconOnly = useContext(IconActions) && icon !== undefined;
  return (
    <a
      {...rest}
      className={buttonLook({ variant, size, narrow, iconOnly, className })}
      data-tip={iconOnly ? (rest["aria-label"] ?? textOf(children)) : undefined}
    >
      {icon !== undefined && <Icon d={icon} size={iconSize ?? (iconOnly ? "sm" : "xs")} />}
      {iconOnly ? <VisuallyHidden>{children}</VisuallyHidden> : children}
    </a>
  );
}
