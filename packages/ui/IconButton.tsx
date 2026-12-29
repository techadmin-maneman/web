// A control that is only its icon, a finger's square and named for a screen reader: the back arrow at a screen's head, a
// sheet's way out, the alerts bell. Its name is its tip (./ActionTips.tsx) wherever there is a pointer to rest on it.
// Given `to` or `href` it is a link, to a page of the app or anywhere else.
//
//   <IconButton d={ICONS.cross} label={copy.close} onClick={close} />
//   <IconButton to="/alerts" d={GLYPHS.bell} label={copy.bell(unread)} count={unread} />

import { quantity } from "@maneman/web-kit/figures";
import type { ButtonHTMLAttributes, MouseEvent, Ref } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { useWaits } from "./icon-actions.ts";
import { back, followLink, go } from "./router.tsx";
import { Spinner } from "./Spinner.tsx";
import { useLate } from "./useLate.ts";
import styles from "./icon-button.module.css";

/** A finger's square, or a small one in a row or a panel's head at a desk. */
export type IconButtonSize = "md" | "small";

/** The look, for a link that is only its icon: a screen's way back to another page, or the site's WhatsApp chat. */
export const iconButtonLook = (className?: string, edged = false, size: IconButtonSize = "md"): string =>
  classes(styles.iconButton, size === "small" && styles.small, edged && styles.edged, className);

/** The most a count says as itself. */
const MOST = 99;

type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-label" | "children" | "className" | "title"
> & {
  /** The icon's path, from @maneman/brand/icons. */
  readonly d: string;
  /** What it does, with its count where it has one: "Back", "Alerts, 3 new". */
  readonly label: string;
  readonly size?: IconButtonSize;
  /** A page of the app it goes to. */
  readonly to?: string;
  /** The way back: to the page they came from, or to `to` where they came from none. */
  readonly goesBack?: boolean;
  /** Anywhere else it goes to. */
  readonly href?: string;
  /** Opened beside the app. */
  readonly newTab?: boolean;
  /** How many wait behind it; none shows for nought. */
  readonly count?: number;
  /** Working on what the press asked for: said to a screen reader at once, and a second press does nothing. */
  readonly busy?: boolean;
  /** Waiting for what a button beside it sent, as a `Button`'s: a press does nothing, and it is not drawn dim. */
  readonly settling?: boolean;
  /** Edged, as a stepper's minus and plus are. */
  readonly edged?: boolean;
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLButtonElement>;
};

export function IconButton({
  d,
  label,
  size = "md",
  to,
  goesBack = false,
  href,
  newTab = false,
  count = 0,
  busy = false,
  settling: beside = false,
  edged = false,
  className,
  type = "button",
  onClick,
  ...rest
}: IconButtonProps) {
  const late = useLate(busy);
  const settling = useWaits(rest) || beside;
  const look = {
    className: iconButtonLook(className, edged, size),
    "aria-label": label,
    "data-tip": label,
  };
  const icon = size === "small" ? "sm" : "md";
  const drawn = (
    <>
      {late ? <Spinner size={icon} atOnce /> : <Icon d={d} size={icon} />}
      {count > 0 && (
        <span className={styles.count} aria-hidden="true">
          {count > MOST ? `${quantity(MOST)}+` : quantity(count)}
        </span>
      )}
    </>
  );
  const goes = to ?? href;
  if (goes !== undefined) {
    const beside = newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
    return (
      <a
        {...look}
        {...beside}
        href={goes}
        onClick={
          to === undefined
            ? undefined
            : (event) => {
                followLink(event, to, goesBack ? back : go);
              }
        }
      >
        {drawn}
      </a>
    );
  }
  const press = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy || settling) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button
      {...rest}
      {...look}
      type={type}
      aria-busy={busy ? true : undefined}
      {...(settling ? { "aria-disabled": true, "data-settling": true } : {})}
      onClick={press}
    >
      {drawn}
    </button>
  );
}
