// A button that opens a small panel beside it (WAI-ARIA's disclosure pattern): the account's menu, a row's further
// actions. Escape, a press outside it, or choosing inside it closes it, and the keyboard goes back to the button. It
// stands over everything beside its button, inside the window and scrolling where it must (./useBeside.ts), and the
// arrows and letters move along it (./useMenuKeys.ts). On a phone it is a sheet.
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
import { useIsPhone } from "./media.ts";
import { leave } from "./overlay-leave.ts";
import { Sheet } from "./Sheet.tsx";
import { typeLook } from "./type.ts";
import { useBeside } from "./useBeside.ts";
import { focusMenu, MENU_ITEM, useMenuKeys } from "./useMenuKeys.ts";
import { CLOSE } from "./words.ts";
import styles from "./popover.module.css";

/** A press outside the popover closes it, and so does Escape, which hands the keyboard back to its button. */
function useDismissed(
  open: boolean,
  trigger: RefObject<HTMLElement | null>,
  setOpen: (open: boolean) => void,
): readonly [RefObject<HTMLDivElement | null>, () => void] {
  const root = useRef<HTMLDivElement>(null);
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
  }, [open, trigger, setOpen]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return [root, close];
}

const TRIGGERS = {
  plain: typeLook("secondary", styles.trigger),
  field: typeLook("body", styles.field),
  box: typeLook("body", styles.box),
  ink: styles.ink,
} as const;

/** What the button shows: its words, a field's icon and arrow, a box's count. */
function Shown(props: {
  readonly look: keyof typeof TRIGGERS;
  readonly icon: string | undefined;
  readonly count: number | undefined;
  readonly children: ReactNode;
}) {
  const { icon, count, children } = props;
  if (props.look === "field")
    return (
      <>
        {icon !== undefined && <Icon d={icon} size="xs" />}
        <span className={styles.chosen}>{children}</span>
        <Icon d={ICONS.selectArrow} size="xs" />
      </>
    );
  return (
    <>
      {children}
      {count !== undefined && count > 0 && <span className={styles.count}>{quantity(count)}</span>}
    </>
  );
}

/** The panel, for as long as it is open; a copy of it is seen going back to its button (./overlay-leave.ts). */
function Panel(props: {
  readonly id: string;
  readonly align: "start" | "end";
  readonly trigger: RefObject<HTMLButtonElement | null>;
  /** Opened from the keyboard, which then goes into it. */
  readonly byKey: RefObject<boolean>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { byKey } = props;
  const panel = useRef<HTMLDivElement>(null);
  const takeBack = useRef<(() => void) | null>(null);
  const keys = useMenuKeys(panel, props.onClose);
  useBeside(true, props.trigger, panel, { align: props.align, room: "side" });
  useLayoutEffect(() => {
    const shown = panel.current;
    if (shown === null) return undefined;
    // As it is developed, React takes each part off the page and puts it back at once: that one was never leaving.
    takeBack.current?.();
    if (byKey.current) focusMenu(shown);
    return () => {
      takeBack.current = leave(shown);
    };
  }, [byKey]);
  return (
    // The keys move along its items, each a button or a link of its own.
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions
    <div ref={panel} id={props.id} popover="manual" className={styles.panel} data-ground="card" onKeyDown={keys}>
      {props.children}
    </div>
  );
}

/** The panel on a phone, where its items stand in a sheet under its name. */
function InSheet(props: {
  readonly id: string;
  readonly title: string;
  readonly onClose: (open: false) => void;
  readonly children: ReactNode;
}) {
  return (
    <Sheet
      title={props.title}
      closeLabel={CLOSE}
      onClose={() => {
        props.onClose(false);
      }}
    >
      <div id={props.id} className={typeLook("body", styles.inSheet)}>
        {props.children}
      </div>
    </Sheet>
  );
}

export function Popover({
  label,
  title,
  button,
  align = "end",
  look = "plain",
  icon,
  count,
  busy = false,
  bare,
  className,
  children,
}: {
  /**
   * The button's name, read out: "Account", "More for Rohit Malhotra". A picker's says what it picks and holds the
   * words it shows: "City: All cities".
   */
  readonly label: string;
  /** Its name over it on a phone, where it is a sheet; its label unless it says otherwise. */
  readonly title?: string;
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
  /** Kept for the flow builder: it opens on the side that has the room. */
  readonly side?: "below" | "above";
  /** A field's icon, before its words. */
  readonly icon?: string | undefined;
  /** How many are new, beside a box's words; none is drawn at nought. */
  readonly count?: number | undefined;
  /** Working on what was last chosen in it: drawn dimmed, said to a screen reader, and a press does nothing. */
  readonly busy?: boolean;
  /** No frame of its own, as what it holds draws one; and its button's own look, with what a form's Field gives it. */
  readonly bare?: ButtonHTMLAttributes<HTMLButtonElement>;
  readonly className?: string | undefined;
  readonly children: (close: () => void, button: RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const byKey = useRef(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const inSheet = useIsPhone() && bare === undefined;
  const [root, close] = useDismissed(open && !inSheet, trigger, setOpen);
  const held = open && children(close, trigger);
  return (
    <div className={classes(styles.root, className)} ref={root}>
      <button
        ref={trigger}
        type="button"
        className={TRIGGERS[look]}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-busy={busy ? true : undefined}
        {...bare}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || bare !== undefined || busy) return;
          event.preventDefault();
          byKey.current = true;
          setOpen(true);
        }}
        onClick={({ detail }) => {
          byKey.current = detail === 0;
          if (!busy) setOpen(!open);
        }}
      >
        <Shown look={look} icon={icon} count={count}>
          {button}
        </Shown>
      </button>
      {open && bare !== undefined && (
        <div id={id} className={classes(styles.bare, styles[align])} data-ground="card">
          {held}
        </div>
      )}
      {open && inSheet && (
        <InSheet id={id} title={title ?? label} onClose={setOpen}>
          {held}
        </InSheet>
      )}
      {open && !inSheet && bare === undefined && (
        <Panel id={id} align={align} trigger={trigger} byKey={byKey} onClose={close}>
          {held}
        </Panel>
      )}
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
      {...MENU_ITEM}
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
  children,
}: {
  readonly onClick: () => void;
  readonly tone?: "plain" | "danger";
  readonly children: ReactNode;
}) {
  return (
    <button
      {...MENU_ITEM}
      type="button"
      className={classes(typeLook("body", styles.item), tone === "danger" && styles.danger)}
      onClick={onClick}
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
    <a {...MENU_ITEM} className={typeLook("body", styles.item)} href={href} onClick={onClick}>
      {children}
    </a>
  );
}
