// What a part shown on the library's page is (./LibraryPage.tsx), and the few helpers its samples are written with: a
// part with its states, a state only a mouse or a keyboard makes, a value the sample keeps, and one pressed open.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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

const CONTROLS = "button, a, input, select, textarea, summary, [tabindex]";

/** Marks the control in `children` for the picture run (e2e/kit/pictures.kit.ts), at `at` among them. */
export function Force({ as, at = 0, children }: { as: Forced; at?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    box.current?.querySelectorAll<HTMLElement>(CONTROLS)[at]?.setAttribute("data-force", as);
  }, [as, at]);
  return (
    <div className={styles.within} ref={box}>
      {children}
    </div>
  );
}

/** A control at rest, then with the pointer over it, pressed, and reached with the keyboard. */
export const touched = (draw: Drawn): readonly (readonly [string, Drawn])[] => [
  [STATES.rest, draw],
  [STATES.hover, (ground) => <Force as="hover">{draw(ground)}</Force>],
  [STATES.pressed, (ground) => <Force as="active">{draw(ground)}</Force>],
  [STATES.focus, (ground) => <Force as="focus-visible">{draw(ground)}</Force>],
];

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

/** Presses the first button in `children`, or box that opens a list, as the sample is drawn: what opens only so. */
export function PressedOpen({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (pressed.current) return;
    pressed.current = true;
    box.current?.querySelector<HTMLElement>('button, [role="combobox"]')?.click();
  }, []);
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
