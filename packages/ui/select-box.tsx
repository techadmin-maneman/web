// One of a few to choose, which ./Field.tsx gives out as Select: the browser's own control, so its label, its form and
// a phone's own list work as they do with any. Where a mouse presses it and it holds more than are read at a glance, a
// list that can be searched opens beside it instead (./long-list.tsx).

import { ICONS } from "@maneman/brand/icons";
import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { boxLook, lineOf, type Sized } from "./box-look.ts";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { pressedPart } from "./lazyScreen.ts";
import { hasFinePointer } from "./media.ts";
import type { PickItem } from "./PickList.tsx";
import { typeLook } from "./type.ts";
import styles from "./field.module.css";

const longList = pressedPart(() => import("./long-list.tsx").then((module) => module.LongList));

/** The longest list that is read at a glance. */
const GLANCE = 10;

/** The keys that open a list. */
const OPENERS: readonly string[] = [" ", "Enter", "ArrowDown"];

/** What can be chosen, each by its place among the options, and by its group where it has one. */
const itemsOf = (select: HTMLSelectElement): readonly PickItem[] =>
  [...select.options].flatMap((option, index) => {
    const group = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null;
    if (option.disabled || group?.disabled === true) return [];
    return [{ key: String(index), label: option.label, detail: group?.label, chosen: index === select.selectedIndex }];
  });

/** Its name, as a screen reader has it. */
const nameOf = (select: HTMLSelectElement): string =>
  select.getAttribute("aria-label") ?? select.labels[0]?.textContent ?? "";

/** The option at `index` chosen as a person chooses it, so its form hears what the browser's own list would say. */
function chooseAt(select: HTMLSelectElement, index: number): void {
  if (select.selectedIndex === index) return;
  select.selectedIndex = index;
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

type Attributes = SelectHTMLAttributes<HTMLSelectElement>;

/** The browser's control and, while it is open, the long list beside it. */
function useLongList(own: Attributes) {
  const box = useRef<HTMLSelectElement>(null);
  const [items, setItems] = useState<readonly PickItem[] | null>(null);
  const LongList = longList.here();
  /** Asked for, and its code not here yet. */
  const waiting = items !== null && LongList === null;
  useEffect(() => {
    if (!waiting) return undefined;
    let givenUp = false;
    longList.fetch().then(
      () => {
        if (!givenUp) setItems((asked) => asked && [...asked]);
      },
      (error: unknown) => {
        // The screen says so, as it does of any part whose code does not come.
        if (!givenUp)
          setItems(() => {
            throw error;
          });
      },
    );
    return () => {
      givenUp = true;
    };
  }, [waiting]);
  // As the press began: one that closes the list does not open it again, and a finger has the phone's own.
  const press = useRef({ open: false, finger: false });
  const open = (select: HTMLSelectElement): boolean => {
    const found = hasFinePointer() ? itemsOf(select) : [];
    if (found.length <= GLANCE) return false;
    select.focus();
    if (!press.current.open) setItems(found);
    else if (waiting) setItems(null);
    return true;
  };
  const handlers = {
    onPointerDown: (event: PointerEvent<HTMLSelectElement>) => {
      own.onPointerDown?.(event);
      press.current = { open: items !== null, finger: event.pointerType === "touch" };
    },
    onMouseDown: (event: MouseEvent<HTMLSelectElement>) => {
      own.onMouseDown?.(event);
      if (event.button === 0 && !press.current.finger && open(event.currentTarget)) event.preventDefault();
    },
    onKeyDown: (event: KeyboardEvent<HTMLSelectElement>) => {
      own.onKeyDown?.(event);
      if (waiting && event.key !== "Tab" && !event.ctrlKey && !event.metaKey) {
        // A letter would choose for a person who means to search, and Escape is the list's, not the drawer's.
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") setItems(null);
        return;
      }
      if (event.defaultPrevented || !OPENERS.includes(event.key) || event.ctrlKey || event.metaKey) return;
      press.current = { open: false, finger: false };
      if (open(event.currentTarget)) event.preventDefault();
    },
    onBlur: (event: FocusEvent<HTMLSelectElement>) => {
      own.onBlur?.(event);
      if (waiting) setItems(null);
    },
  };
  const list = items !== null && LongList !== null && box.current !== null && (
    <LongList
      label={nameOf(box.current)}
      items={items}
      beside={box}
      onClose={() => {
        setItems(null);
      }}
      onChoose={(key) => {
        if (box.current !== null) chooseAt(box.current, Number(key));
      }}
    />
  );
  return { ref: box, handlers, list };
}

interface BoxLook extends Sized {
  readonly look?: "box";
  /** A list that narrows what a page shows, drawn as a filter's chip: filled once it narrows. */
  readonly pill?: boolean;
}

/** A card: what it chooses, small, over what is chosen, as a comparison's two visits. */
interface CardLook {
  readonly look: "card";
  /** What it chooses, its name to a screen reader too. */
  readonly label: string;
  /** What is chosen, as the card shows it. */
  readonly shown: ReactNode;
  readonly onInk?: boolean;
}

function ComparedVisit({ look: _look, label, shown, onInk = false, className, ...rest }: Attributes & CardLook) {
  const long = useLongList(rest);
  return (
    <>
      <label className={classes(styles.choiceCard, onInk && styles.onInk, className)}>
        <span className={typeLook("caption", styles.choiceName)}>{label}</span>
        <span className={typeLook("body")} aria-hidden="true">
          {shown}
        </span>
        <select
          {...rest}
          {...long.handlers}
          ref={long.ref}
          className={typeLook("body", styles.choiceOver)}
          aria-label={label}
        />
        <Icon className={styles.choiceArrow} d={ICONS.selectArrow} size="sm" />
      </label>
      {long.list}
    </>
  );
}

function SelectBox({ look: _look, className, compact, onInk, width, pill = false, ...rest }: Attributes & BoxLook) {
  const long = useLongList(rest);
  return (
    <>
      <select
        {...rest}
        {...long.handlers}
        ref={long.ref}
        className={classes(boxLook, lineOf({ compact, onInk, width }), styles.select, pill && styles.pill, className)}
      />
      {long.list}
    </>
  );
}

export function Select(props: Attributes & (BoxLook | CardLook)) {
  return props.look === "card" ? <ComparedVisit {...props} /> : <SelectBox {...props} />;
}
