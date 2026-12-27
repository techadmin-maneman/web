// The panel for choosing one of a long list: someone to give a task to, a city. It stands in a menu's panel
// (./Popover.tsx), which draws its frame, places it, and is a sheet on a phone. Over ten, a search box stands at its top
// and takes the keyboard, and the list narrows to what is typed. The arrows mark a row, and in a list with no box so do
// Home, End and a letter, which goes to the next that starts with it. Enter takes the one marked, and Escape closes it
// (WAI-ARIA's combobox with a listbox).
//
//   <Popover look="field" label={copy.assignTo} button={copy.assignTo}>
//     {(close) => <PickList label={copy.assignTo} items={people} onChoose={assign} onClose={close} />}
//   </Popover>

import { ICONS } from "@maneman/brand/icons";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { TextInput } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { Initials } from "./Initials.tsx";
import { Matched } from "./Matched.tsx";
import { typeLook } from "./type.ts";
import { tables } from "./words.ts";
import styles from "./pick-list.module.css";

/** The longest list that is read at a glance, with no box to narrow it. */
const GLANCE = 10;

export interface PickItem {
  readonly key: string;
  readonly label: string;
  /** A few words about it, at the right. */
  readonly detail?: string | undefined;
  /** Where it is a person, their name, for their initials before it. */
  readonly person?: string | undefined;
  /** Given for one, each row keeps a tick's room, and the one chosen is ticked. */
  readonly chosen?: boolean | undefined;
}

const has = (label: string, words: string): boolean => label.toLowerCase().includes(words.trim().toLowerCase());

const firstMarked = (items: readonly PickItem[]): number =>
  Math.max(
    0,
    items.findIndex((item) => item.chosen === true),
  );

/** Where a key goes in a list with no box to type in; none for one that moves nothing. */
function goingTo(event: KeyboardEvent, items: readonly PickItem[], at: number): number {
  if (event.key === "Home") return 0;
  if (event.key === "End") return items.length - 1;
  if (event.key.length !== 1 || event.key === " " || event.ctrlKey || event.metaKey || event.altKey) return -1;
  const starts = (item: PickItem) => item.label.toLowerCase().startsWith(event.key.toLowerCase());
  const after = items.findIndex((item, index) => index > at && starts(item));
  return after === -1 ? items.findIndex(starts) : after;
}

/** The row marked, the words typed, and the keys that move it. */
function usePicking(
  items: readonly PickItem[],
  list: RefObject<HTMLElement | null>,
  take: (item: PickItem) => void,
  onClose: () => void,
) {
  const [typed, setTyped] = useState("");
  const [marked, setMarked] = useState(() => firstMarked(items));
  const shown = items.filter((item) => has(item.label, typed));
  // The list may be read again, shorter, while it is open.
  const at = Math.min(marked, shown.length - 1);
  // A row under the pointer is in sight already: only the keys and the words bring theirs into it.
  const show = (to: number) => {
    setMarked(to);
    list.current?.querySelectorAll('[role="option"]').item(to).scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (shown.length > 0) show((at + step + shown.length) % shown.length);
    } else if (event.key === "Enter" || (event.key === " " && items.length <= GLANCE)) {
      const item = shown[at];
      if (item !== undefined) take(item);
    } else if (event.key === "Escape") onClose();
    else {
      const to = items.length > GLANCE ? -1 : goingTo(event, shown, at);
      if (to === -1) return;
      show(to);
    }
    // The panel alone, not the drawer or the form it may stand in.
    event.preventDefault();
    event.stopPropagation();
  };
  const type = (words: string) => {
    setTyped(words);
    setMarked(words.trim() === "" ? firstMarked(items) : 0);
  };
  return { typed, type, shown, at, setMarked, onKeyDown };
}

/** The keyboard goes to it as it opens, on the one chosen, and it keeps the width it opened at as it narrows. */
function useOpened(root: RefObject<HTMLElement | null>, taker: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const { current } = root;
    if (current === null) return;
    current.style.setProperty("--pick-width", `${String(current.offsetWidth)}px`);
    current.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    taker.current?.focus({ preventScroll: true });
  }, [root, taker]);
}

/** One row: a tick's room where the list has them, a person's initials, the name and what is said of it. */
function Row(props: {
  readonly id: string;
  readonly item: PickItem;
  readonly typed: string;
  readonly marked: boolean;
  readonly ticks: boolean;
  /** Another act is on its way: it keeps its look, and neither a pointer nor a press does anything. */
  readonly settling: boolean;
  readonly onMark: () => void;
  readonly onTake: () => void;
}) {
  const { item } = props;
  return (
    <button
      type="button"
      id={props.id}
      role="option"
      tabIndex={-1}
      aria-selected={item.chosen === true}
      data-marked={props.marked}
      {...(props.settling ? { "aria-disabled": true, "data-settling": true } : {})}
      className={typeLook("body", styles.option)}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse" && !props.settling) props.onMark();
      }}
      onPointerDown={(event) => {
        // The keyboard stays where it is until the choice is made.
        event.preventDefault();
      }}
      onClick={props.onTake}
    >
      {props.ticks && <span className={styles.tick}>{item.chosen === true && <Icon d={ICONS.tick} size="xs" />}</span>}
      {item.person !== undefined && <Initials name={item.person} small />}
      <span className={styles.label}>
        <Matched name={item.label} typed={props.typed} />
      </span>
      {item.detail !== undefined && <span className={typeLook("caption", styles.detail)}>{item.detail}</span>}
    </button>
  );
}

export function PickList(props: {
  /** What it chooses, read out as the list's name. */
  readonly label: string;
  readonly items: readonly PickItem[];
  /** What was sent beside it is on its way: a choice does nothing, and the list stays for when that ends. */
  readonly held?: boolean;
  readonly onChoose: (key: string) => void;
  readonly onClose: () => void;
}) {
  const { label, items } = props;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const long = items.length > GLANCE;
  const take = ({ key }: PickItem) => {
    if (props.held === true) return;
    props.onClose();
    props.onChoose(key);
  };
  const { typed, type, shown, at, setMarked, onKeyDown } = usePicking(items, list, take, props.onClose);
  useOpened(root, long ? box : list);
  const optionId = (index: number) => `${id}-option-${String(index)}`;
  const marked = shown.length === 0 ? undefined : optionId(at);
  const ticks = items.some((item) => item.chosen !== undefined);
  return (
    <div className={styles.root} ref={root}>
      {long && (
        <div className={styles.search}>
          <TextInput
            ref={box}
            type="search"
            className={styles.box}
            role="combobox"
            aria-label={tables.search}
            aria-expanded
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={marked}
            autoComplete="off"
            value={typed}
            onKeyDown={onKeyDown}
            onChange={(event) => {
              type(event.currentTarget.value);
            }}
          />
        </div>
      )}
      <div
        ref={list}
        id={`${id}-list`}
        className={styles.list}
        role="listbox"
        aria-label={label}
        {...(long ? {} : { tabIndex: 0, "aria-activedescendant": marked, onKeyDown })}
      >
        {shown.map((item, index) => (
          <Row
            key={item.key}
            id={optionId(index)}
            item={item}
            typed={typed}
            marked={index === at}
            ticks={ticks}
            settling={props.held === true}
            onMark={() => {
              setMarked(index);
            }}
            onTake={() => {
              take(item);
            }}
          />
        ))}
      </div>
      <p className={typeLook("secondary", styles.none)} role="status">
        {shown.length === 0 && tables.none}
      </p>
    </div>
  );
}
