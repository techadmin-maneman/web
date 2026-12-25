// A button that opens a small panel beside it (WAI-ARIA's disclosure pattern): the account's menu, a row's further
// actions. Escape, a press outside it, or choosing inside it closes it, and the keyboard goes back to the button. A
// panel that would run past the page's edge, as from a button at a phone's right, moves in from it.
//
//   <Popover label={copy.account} button={initials}>
//     {(close) => <PopoverItem onClick={() => { close(); signOut(); }}>{copy.signOut}</PopoverItem>}
//   </Popover>
//
// A picker is the same, its button drawn as a field showing what is chosen, its items ticked:
//
//   <Popover look="field" icon={GLYPHS.pin} label={copy.city(chosen)} button={chosen}>
//     {(close) => cities.map((city) => <PopoverChoice key={city} chosen={city === chosen} … />)}
//   </Popover>
//
// One that holds more than a list, as a calendar, is `bare`: what it holds draws its own frame, over everything, beside
// the button it is given, where a drawer's edge cannot cut it (./useBeside.ts).

import { quantity } from "@maneman/web-kit/figures";
import { ICONS } from "@maneman/brand/icons";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./popover.module.css";

/** The room kept between the page's edge and a panel moved in from it, in pixels. */
const GAP = 8;

/** Moves a panel in from an edge of the page it runs past; one within the page stays at its button. */
function keepOnPage(panel: HTMLElement): void {
  panel.style.setProperty("--panel-x", "0px");
  const { left, right } = panel.getBoundingClientRect();
  const page = document.documentElement.clientWidth;
  if (left >= 0 && right <= page) return;
  const by = right > page ? Math.max(page - GAP - right, GAP - left) : GAP - left;
  panel.style.setProperty("--panel-x", `${String(Math.round(by))}px`);
}

/** The panel, kept on the page from before it is first seen, and as the window changes size. */
function usePanelOnPage(open: boolean) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (panel.current !== null) keepOnPage(panel.current);
    };
    place();
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
    };
  }, [open]);
  return panel;
}

/** A press outside the popover closes it, and so does Escape, which hands the keyboard back to its button. */
function useDismissed(
  open: boolean,
  root: RefObject<HTMLElement | null>,
  trigger: RefObject<HTMLElement | null>,
  setOpen: (open: boolean) => void,
): void {
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The popover alone, not the drawer it may stand in, which the browser would close on the same key.
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open, root, trigger, setOpen]);
}

const TRIGGERS = {
  plain: typeLook("secondary", styles.trigger),
  field: typeLook("body", styles.field),
  box: typeLook("body", styles.box),
  ink: styles.ink,
} as const;

export function Popover({
  label,
  button,
  align = "end",
  look = "plain",
  side = "below",
  icon,
  count,
  busy = false,
  settling = false,
  bare,
  className,
  children,
}: {
  /**
   * The button's name, read out: "Account", "More for Rohit Malhotra". A picker's says what it picks and holds the
   * words it shows: "City: All cities".
   */
  readonly label: string;
  /** What the button shows: initials, an icon, or a picker's choice. */
  readonly button: ReactNode;
  /** Which edge of the button the panel lines up with. */
  readonly align?: "start" | "end";
  /**
   * `field` draws the button as a box showing what is chosen, with the arrow a select has: a picker. `box` draws the
   * same box without the arrow, as wide as its words: the header's Mine. `ink` draws it as words on the navigation's
   * ink, as the account in its foot.
   */
  readonly look?: "plain" | "field" | "box" | "ink";
  /** Whether the panel opens beneath the button or above it, as from the foot of the window. */
  readonly side?: "below" | "above";
  /** A field's icon, before its words. */
  readonly icon?: string | undefined;
  /** How many are new, beside a box's words; none is drawn at nought. */
  readonly count?: number | undefined;
  /** Working on what was last chosen in it: drawn dimmed, said to a screen reader, and a press does nothing. */
  readonly busy?: boolean;
  /** Another beside it is working: it keeps its look, and a press does nothing. */
  readonly settling?: boolean;
  /** No frame of its own, as what it holds draws one; and its button's own look, with what a form's Field gives it. */
  readonly bare?: ButtonHTMLAttributes<HTMLButtonElement>;
  readonly className?: string | undefined;
  readonly children: (close: () => void, button: RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = usePanelOnPage(open);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useDismissed(open, root, trigger, setOpen);
  return (
    <div className={classes(styles.root, className)} ref={root}>
      <button
        ref={trigger}
        type="button"
        className={TRIGGERS[look]}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-busy={busy ? true : undefined}
        {...(settling ? { "aria-disabled": true, "data-settling": true } : {})}
        {...bare}
        onClick={() => {
          if (!busy && !settling) setOpen((now) => !now);
        }}
      >
        {look === "field" && icon !== undefined && <Icon d={icon} size="xs" />}
        {look === "field" ? <span className={styles.chosen}>{button}</span> : button}
        {look === "field" && <Icon d={ICONS.selectArrow} size="xs" />}
        {look !== "field" && count !== undefined && count > 0 && (
          <span className={styles.count}>{quantity(count)}</span>
        )}
      </button>
      <div
        ref={panel}
        id={id}
        className={classes(
          bare === undefined ? styles.panel : styles.bare,
          styles[align],
          side === "above" && styles.above,
        )}
        hidden={!open}
        data-ground="card"
      >
        {open && children(close, trigger)}
      </div>
    </div>
  );
}

/** A line of words in the panel that does nothing: who is signed in. */
export function PopoverNote({ children }: { readonly children: ReactNode }) {
  return <p className={typeLook("secondary", styles.note)}>{children}</p>;
}

/** The name over a run of the panel's items: a picker's places, by kind. */
export function PopoverHeading({ children }: { readonly children: ReactNode }) {
  return <p className={typeLook("secondary", styles.heading)}>{children}</p>;
}

/**
 * One of a picker's choices: ticked when chosen, with a figure about it at the right, in the warning tone where the
 * figure is something to act on.
 */
export function PopoverChoice({
  chosen,
  detail,
  detailTone = "muted",
  onClick,
  children,
}: {
  readonly chosen: boolean;
  readonly detail?: ReactNode;
  readonly detailTone?: "muted" | "warning";
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={classes(typeLook("body", styles.item), styles.choice)}
      aria-current={chosen ? "true" : undefined}
      onClick={onClick}
    >
      <span className={styles.tick}>{chosen && <Icon d={ICONS.tick} size="xs" />}</span>
      <span className={styles.choiceName}>{children}</span>
      {detail !== undefined && (
        <span
          className={classes(typeLook("secondary", styles.detail), detailTone === "warning" && styles.detailWarning)}
        >
          {detail}
        </span>
      )}
    </button>
  );
}

/** A few controls in the panel under their name, as the theme's three are. */
export function PopoverGroup({
  label,
  note,
  children,
}: {
  readonly label: string;
  /** A line beneath the controls, running on within the panel's width: why the choice has no effect yet, say. */
  readonly note?: string | null | undefined;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={styles.group} role="group" aria-labelledby={id}>
      <span className={typeLook("secondary", styles.groupLabel)} id={id}>
        {label}
      </span>
      <div className={styles.groupControls}>{children}</div>
      {typeof note === "string" && <p className={typeLook("secondary", styles.groupNote)}>{note}</p>}
    </div>
  );
}

/** One action in the panel, a row of its width. */
export function PopoverItem({
  onClick,
  tone = "plain",
  settling = false,
  children,
}: {
  readonly onClick: () => void;
  /** Another act is on its way: a press does nothing meanwhile, and it keeps its look. */
  readonly settling?: boolean;
  readonly tone?: "plain" | "danger";
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={classes(typeLook("body", styles.item), tone === "danger" && styles.danger)}
      {...(settling ? { "aria-disabled": true, "data-settling": true } : {})}
      onClick={() => {
        if (!settling) onClick();
      }}
    >
      {children}
    </button>
  );
}

/** A way out of the console from the panel, as Access's sign-out is: a full page load, not a move within it. */
export function PopoverLink({
  href,
  onClick,
  children,
}: {
  readonly href: string;
  readonly onClick?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <a className={typeLook("body", styles.item)} href={href} onClick={onClick}>
      {children}
    </a>
  );
}
