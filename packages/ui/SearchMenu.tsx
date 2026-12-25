// A search box whose results open in a panel beneath it, under their groups' names (WAI-ARIA's combobox with a
// listbox): the console's search, in its header and on a phone's search sheet, and a form's box with a long list. The
// arrow keys move through the results, and once something is typed the first is marked from the start. Enter chooses the
// one marked. Escape closes the panel, and so does a press outside it; `inPlace`, it stays open until the form is sent.
//
//   <SearchMenu label={copy.search} value={text} onChange={setText} none={copy.none} state={found.state}
//     groups={[{ key: "clients", name: copy.clients, results: [{ key, label, detail, onChoose }] }]} />

import { GLYPHS } from "@maneman/brand/icons";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { classes } from "./classes.ts";
import { Field, TextInput, type FieldControl } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { Matched } from "./Matched.tsx";
import { leave } from "./overlay-leave.ts";
import { Spinner } from "./Spinner.tsx";
import { typeLook } from "./type.ts";
import { useBeside } from "./useBeside.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { states } from "./words.ts";
import styles from "./search-menu.module.css";
import boxStyles from "./search-input.module.css";

export interface SearchResult {
  readonly key: string;
  readonly label: ReactNode;
  /** A figure about it at the right: a mobile number, a city. */
  readonly detail?: ReactNode;
  readonly onChoose: () => void;
}

export interface SearchGroup {
  readonly key: string;
  /** Its name over its results; none drawn without one. */
  readonly name?: string | undefined;
  readonly results: readonly SearchResult[];
}

/** Whether the panel is open, the result moved to, and its keys: arrows to move, Enter to open, Escape out. */
function useMenu(value: string, results: readonly SearchResult[], stands?: boolean, inPlace?: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);
  const [moved, setMoved] = useState(-1);
  const [pointed, setPointed] = useState(false);
  // With nothing typed, only one moved to: the first of a whole list is nobody's choice.
  const active = Math.min(moved === -1 && value.trim() !== "" ? 0 : moved, results.length - 1);
  // Open where it has something to show: a result, or the line that says none matches or that it is still asking.
  const open = (stands ?? opened) && (value.trim() !== "" || results.length > 0);
  useEffect(() => {
    setMoved(-1);
  }, [value]);
  useEffect(() => {
    if (!opened || stands !== undefined) return;
    // In place it covers nothing, and shut by a press elsewhere it would move what was pressed: it goes as a form is sent.
    const leaving = inPlace ? "submit" : "pointerdown";
    const away = (event: Event) => {
      // What is told to the document is of a node in it.
      if (root.current?.contains(event.target as Node) !== true) setOpened(false);
    };
    document.addEventListener(leaving, away);
    return () => {
      document.removeEventListener(leaving, away);
    };
  }, [opened, stands, inPlace]);
  // Heard as the page has it, before the row it may be in puts its value back; and the drawer goes by the browser's own
  // Escape, which only this stops.
  useEffect(() => {
    const menu = root.current;
    if (!open || stands !== undefined || menu === null) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpened(false);
    };
    menu.addEventListener("keydown", escape);
    return () => {
      menu.removeEventListener("keydown", escape);
    };
  }, [open, stands]);
  const choose = (result: SearchResult | undefined) => {
    if (result === undefined) return;
    setOpened(false);
    result.onChoose();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Held shut, it has no results to move through, and Enter is the form's.
    if (stands === false) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpened(true);
      if (results.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setPointed(false);
      setMoved((active + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      // Shut, no result is seen to be marked: Enter shows them again.
      if (open) choose(results[active]);
      else setOpened(true);
    }
  };
  return {
    root,
    open,
    active,
    pointed,
    mark: (to: number) => {
      setPointed(true);
      setMoved(to);
    },
    choose,
    onKeyDown,
    show: () => {
      setOpened(true);
    },
  };
}

/** Brings the result moved to into what the list shows. */
const inView = (option: HTMLElement | null): void => {
  option?.scrollIntoView({ block: "nearest" });
};

/** The panel: each group's name over its results, the one moved to marked; a line where nothing is found. */
function Results({
  id,
  label,
  groups,
  active,
  typed,
  pointed,
  onMark,
  onChoose,
}: {
  readonly id: string;
  readonly label: string;
  readonly groups: readonly SearchGroup[];
  readonly active: number;
  readonly typed: string;
  /** Marked by the pointer, and so in sight already. */
  readonly pointed: boolean;
  readonly onMark: (at: number) => void;
  readonly onChoose: (result: SearchResult) => void;
}) {
  let at = -1;
  return (
    <div id={`${id}-list`} role="listbox" aria-label={label}>
      {groups.map((group) => (
        <div key={group.key} role="group" aria-labelledby={group.name === undefined ? undefined : `${id}-${group.key}`}>
          {group.name !== undefined && (
            <p className={typeLook("secondary", styles.heading)} id={`${id}-${group.key}`} role="presentation">
              {group.name}
            </p>
          )}
          {group.results.map((result) => {
            at += 1;
            const here = at;
            return (
              <button
                key={result.key}
                type="button"
                id={optionId(id, at)}
                role="option"
                tabIndex={-1}
                aria-selected={at === active}
                ref={at === active && !pointed ? inView : null}
                className={typeLook("body", styles.option)}
                onPointerMove={(event) => {
                  if (event.pointerType === "mouse") onMark(here);
                }}
                onPointerDown={(event) => {
                  // The box keeps the keyboard, so the panel stays open until the choice is made.
                  event.preventDefault();
                }}
                onClick={() => {
                  onChoose(result);
                }}
              >
                <span className={styles.label}>
                  {typeof result.label === "string" ? <Matched name={result.label} typed={typed} /> : result.label}
                </span>
                {result.detail !== undefined && (
                  <span className={typeLook("caption", styles.detail)}>{result.detail}</span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const optionId = (id: string, at: number) => `${id}-option-${String(at)}`;

/** How the asking stands: answered, still asked, or not answered at all. */
export type SearchState = "settled" | "finding" | "failed";

/** The line beneath the results: that none matches, only once it is answered, or that they could not be had. */
function Said(props: { readonly state: SearchState; readonly nothing: boolean; readonly none: string }) {
  if (props.state !== "failed" && !props.nothing) return null;
  const said = {
    settled: props.none,
    finding: <VisuallyHidden>{states.loading}</VisuallyHidden>,
    failed: states.failed,
  }[props.state];
  return (
    <p className={typeLook("secondary", styles.none)} role="status">
      {said}
    </p>
  );
}

/** Over the page beneath its box, inside the window; a copy of it is seen going as it shuts (./overlay-leave.ts). */
function Over(props: { readonly at: RefObject<HTMLElement | null>; readonly children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const takeBack = useRef<(() => void) | null>(null);
  useBeside(true, props.at, panel, { room: "side" });
  useLayoutEffect(() => {
    const shown = panel.current;
    if (shown === null) return undefined;
    // As it is developed, React takes each part off the page and puts it back at once: that one was never leaving.
    takeBack.current?.();
    return () => {
      takeBack.current = leave(shown);
    };
  }, []);
  return (
    <div ref={panel} popover="manual" className={classes(styles.panel, styles.over)} data-ground="card">
      {props.children}
    </div>
  );
}

/** The box's icon, or a spinner in its place while the results are asked for. */
const mark = (state: SearchState) => (
  <span className={boxStyles.icon}>
    {state === "finding" ? (
      <Spinner size="sm" atOnce className={styles.finding} />
    ) : (
      <Icon d={GLYPHS.search} size="xs" />
    )}
  </span>
);

/** The panel where it stands: beneath the box in the page's own flow, or over what follows. */
function Panel(props: {
  readonly inPlace: boolean;
  readonly at: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}) {
  if (!props.inPlace) return <Over at={props.at}>{props.children}</Over>;
  return (
    <div className={classes(styles.panel, styles.inPlace)} data-ground="card">
      {props.children}
    </div>
  );
}

export function SearchMenu({
  label,
  value,
  onChange,
  groups,
  none,
  state = "settled",
  keyHint,
  open: stands,
  inPlace,
  control,
  inputRef,
  className,
}: {
  /** The box's name, read out and shown in it until typed in. */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** The results so far, by group, in their order; a group with none is left out. */
  readonly groups: readonly SearchGroup[];
  /** Said in the panel when the words find nothing. */
  readonly none: string;
  /** Whether the results are all in: while they are asked for, a spinner stands in the magnifier's place. */
  readonly state?: SearchState;
  /** The key that takes the keyboard to the box, shown at its end while it is empty. */
  readonly keyHint?: string;
  /**
   * True, the panel stands beneath the box, as on a phone's search sheet, where the results are the page; false, it
   * stays shut, as once a form's box holds the one chosen. Left out, it opens and closes over the page.
   */
  readonly open?: boolean;
  /** Opened, the panel moves down what follows the box: for a long list in a form, which would cover the rest of it. */
  readonly inPlace?: boolean;
  /** What a form's row gives its box, which its name then names: refused, the box is marked, and read with why. */
  readonly control?: FieldControl | undefined;
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly className?: string | undefined;
}) {
  const id = useId();
  const shown = groups.filter((group) => group.results.length > 0);
  const results = shown.flatMap((group) => group.results);
  const menu = useMenu(value, results, stands, inPlace);
  const box = (own: FieldControl) => (
    <div className={boxStyles.box}>
      {mark(state)}
      <TextInput
        {...own}
        ref={inputRef}
        type="search"
        className={classes(boxStyles.input, keyHint !== undefined && styles.hinted)}
        role="combobox"
        aria-expanded={menu.open}
        aria-controls={menu.open ? `${id}-list` : undefined}
        aria-autocomplete="list"
        aria-activedescendant={menu.open && menu.active >= 0 ? optionId(id, menu.active) : undefined}
        autoComplete="off"
        value={value}
        placeholder={label}
        onFocus={menu.show}
        onKeyDown={menu.onKeyDown}
        onChange={(event) => {
          menu.show();
          onChange(event.currentTarget.value);
        }}
      />
      {keyHint !== undefined && value === "" && (
        <kbd className={typeLook("secondary", styles.key)} aria-hidden="true">
          {keyHint}
        </kbd>
      )}
    </div>
  );
  return (
    <div className={classes(styles.root, className)} ref={menu.root}>
      {control === undefined ? (
        <Field label={label} labelHidden className={boxStyles.search}>
          {box}
        </Field>
      ) : (
        <div className={boxStyles.search}>{box(control)}</div>
      )}
      {menu.open && (
        <Panel inPlace={(inPlace ?? stands) === true} at={menu.root}>
          <Results
            id={id}
            label={label}
            groups={shown}
            active={menu.active}
            typed={value}
            pointed={menu.pointed}
            onMark={menu.mark}
            onChoose={menu.choose}
          />
          <Said state={state} nothing={results.length === 0} none={none} />
        </Panel>
      )}
    </div>
  );
}
