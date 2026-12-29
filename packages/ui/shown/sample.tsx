// What a part shown on the library's page is (./LibraryPage.tsx), and the few helpers its samples are written with: a
// part with its states, a state only a mouse or a keyboard makes, a value the sample keeps, and one pressed open.

import { BarPlace } from "../bar-place.ts";
import { UnderForm } from "../form-bar.tsx";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { pressRows } from "../row-press.ts";
import styles from "./library-page.module.css";
import { STATES } from "./words.ts";

/** Where a sample stands: the page's own ground, a card on it, or navy. */
export type Ground = "page" | "card" | "ink";

export interface Sample {
  /** The export's name, as it is imported. */
  readonly part: string;
  /** A word for the state. */
  readonly state: string;
  readonly draw: (ground: Ground) => ReactNode;
  /** The page's own ground alone, unless the part is drawn on others. */
  readonly grounds?: readonly Ground[];
  /** Its name in the address, for what opens over the page: one can be open at a time, so each has a page of its own. */
  readonly opens?: string;
  /** Not on the site, which has no such size and draws none. */
  readonly inApps?: boolean;
}

type Drawn = Sample["draw"];

/** A part that stands on a card and on navy, as well as on the page. */
export const EVERY_GROUND: readonly Ground[] = ["page", "card", "ink"];

/** A part's samples: each a state's word and what draws it. */
export const shown = (
  part: string,
  states: readonly (readonly [state: string, draw: Drawn])[],
  grounds?: readonly Ground[],
): readonly Sample[] =>
  states.map(([state, draw]) => ({ part, state, draw, ...(grounds === undefined ? {} : { grounds }) }));

/** The samples of `parts` on a card, as the console's panels hold them; the others as they were. */
export const onCards = (parts: readonly string[], samples: readonly Sample[]): readonly Sample[] =>
  samples.map((sample) =>
    parts.includes(sample.part) && sample.opens === undefined ? { ...sample, grounds: ["card"] } : sample,
  );

/** What opens over the page, by its name in the address. */
export const opening = (part: string, state: string, opens: string, draw: Drawn): Sample => ({
  part,
  state,
  opens,
  draw,
});

/** The states a mouse or a keyboard makes, which the picture run turns on in the browser. */
type Forced = "hover" | "active" | "focus-visible";

const CONTROLS = "button, a, input, select, textarea, summary, [tabindex], [role=option]";

/**
 * Marks the control in `children` for the picture run (e2e/kit/pictures.kit.ts), at `at` among them, counted from their
 * end below 0. A pointer over a control is over the row and the card that hold it, too: they are marked with it.
 */
export function Force({ as, at = 0, children }: { as: Forced; at?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const control = [...(box.current?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])].at(at);
    // One that cannot be used is never pressed or reached.
    if (control?.matches(":not(:disabled)") !== true) throw new Error(`no control ${String(at)} to mark ${as}`);
    control.dataset.force = as;
    if (as === "focus-visible") return;
    for (let held = control.parentElement; held !== null && held !== box.current; held = held.parentElement) {
      held.dataset.force = as;
    }
    if (box.current === null) return;
    // A row that opens is marked as the pointer comes over it: told of the row, never its button, whose tip would open.
    const stop = pressRows(box.current);
    control.closest("tr")?.dispatchEvent(new Event("pointerover", { bubbles: true }));
    return stop;
  }, [as, at]);
  return (
    <div className={styles.within} ref={box}>
      {children}
    </div>
  );
}

type State = readonly [state: string, draw: Drawn];

const made =
  (state: string, as: Forced) =>
  (draw: Drawn, at = 0): State => [
    state,
    (ground) => (
      <Force as={as} at={at}>
        {draw(ground)}
      </Force>
    ),
  ];

/** One state of the control at `at` among the part's own: the pointer over it, pressed, or reached with the keyboard. */
export const over = made(STATES.hover, "hover");
export const pressed = made(STATES.pressed, "active");
export const reached = made(STATES.focus, "focus-visible");

/** A control at rest, then in each of the three. */
export const touched = (draw: Drawn): readonly State[] => [
  [STATES.rest, draw],
  over(draw),
  pressed(draw),
  reached(draw),
];

/** A control with no look of its own under a pointer: at rest, and reached with the keyboard. */
export const focused = (draw: Drawn): readonly State[] => [[STATES.rest, draw], reached(draw)];

/** States of a part that has them in more than one look, each under that look's name: "Wrong: Keyboard focus". */
export const named = (look: string, states: readonly State[]): readonly State[] =>
  states.map(([state, draw]) => [`${look}: ${state}`, draw]);

/** A value the sample keeps, so its control works on the page as it does on a screen. */
export function Kept<T>({
  start,
  children,
}: {
  start: T;
  children: (value: T, keep: (value: T) => void) => ReactNode;
}) {
  const [value, setValue] = useState(start);
  return children(value, setValue);
}

/** Holds the button in `children` down from the moment it is drawn, and again each time it has been held long enough. */
export function Held({ children }: { children: (again: () => void) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const press = () => {
    box.current?.querySelector("button")?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
  };
  useEffect(press, []);
  return (
    <div className={styles.held} ref={box}>
      {children(press)}
    </div>
  );
}

/**
 * Presses the button in `children` that sends its form, else the first, or the box that opens a list, as it is drawn; and
 * then, with `then`, what that finds in what has opened.
 */
export function PressedOpen({ children, then }: { children: ReactNode; then?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (pressed.current) return;
    pressed.current = true;
    const sends = box.current?.querySelector<HTMLElement>('[type="submit"]');
    (sends ?? box.current?.querySelector<HTMLElement>('button, [role="combobox"]'))?.click();
    if (then === undefined) return;
    // What opens is a part fetched on its own, and a sheet takes no press until it could be read (../useRead.ts).
    const opened = new MutationObserver(() => {
      const next = document.querySelector<HTMLElement>(then);
      if (next?.closest("[data-unread]") !== null) return;
      opened.disconnect();
      next.click();
    });
    opened.observe(document.body, { attributeFilter: ["data-unread"], childList: true, subtree: true });
  }, [then]);
  return (
    <div className={styles.within} ref={box}>
      {children}
    </div>
  );
}

/** Holds a part made for the window's edge, a tab bar or a message at its foot, to a box of its own. */
export function Stage({ tall = false, children }: { tall?: boolean; children: ReactNode }) {
  return <div className={tall ? styles.stageTall : styles.stage}>{children}</div>;
}

/** Nothing: what a sample's control does when it is pressed. */
export const nothing = (): void => undefined;

/** A write that is taken, and one that is refused. */
export const taken = () => Promise.resolve({ ok: true as const, body: null });
export const refused = () => Promise.resolve({ ok: false as const, code: "refused" });

/** Types `words` into the box in `children` once it is drawn, as a person would. */
export function TypedIn({ words, children }: { words: string; children: ReactNode }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = at.current?.querySelector("input");
    if (box === null || box === undefined) throw new Error("no box to type in");
    // Past React's own hold on the box's value, so it hears the change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, words);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }, [words]);
  return (
    <div className={styles.within} ref={at}>
      {children}
    </div>
  );
}

/** Gives the box in `children` a file once it is drawn, as a person choosing one would. */
export function Given({ file, children }: { file: File; children: ReactNode }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = at.current?.querySelector<HTMLInputElement>('input[type="file"]');
    if (box === null || box === undefined) throw new Error("no box to give a file to");
    const given = new DataTransfer();
    given.items.add(file);
    box.files = given.files;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  }, [file]);
  return (
    <div className={styles.within} ref={at}>
      {children}
    </div>
  );
}

/** A form's bar where the console's pages stand it, whichever app draws the library: under its form. */
export const underForm = (what: ReactNode) => () => <BarPlace value={UnderForm}>{what}</BarPlace>;
