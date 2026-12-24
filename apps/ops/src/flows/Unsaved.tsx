// What is typed in a step's drawer and not saved yet: each open box tells its drawer, which asks before it is left for
// good, by its cross or for the drawer its foot opens in its place.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { said as copy } from "../content/said.ts";

/** What a box holds: a new step's name, the words in a language, or a part of a call that both share. */
type What = keyof typeof copy.unsaved.of;
const WHATS = ["name", "en", "hi", "answer", "tries"] as const satisfies readonly What[];

type Tell = (box: string, what: What | null) => void;

const Typing = createContext<Tell>(() => undefined);

/** Tells the drawer whether the box this is called in holds other than it opened with. */
export function useTyped(what: What, typed: string): void {
  const tell = useContext(Typing);
  const box = useId();
  const [first] = useState(typed);
  const isChanged = typed !== first;
  useEffect(() => {
    tell(box, isChanged ? what : null);
    return () => {
      tell(box, null);
    };
  }, [tell, box, isChanged, what]);
}

/** Which languages hold something typed, so their boxes stay as they are while the other is read. */
export function useTypedIn(): readonly [ReadonlySet<What>, Tell] {
  const tell = useContext(Typing);
  const [boxes, setBoxes] = useState<ReadonlyMap<string, What>>(new Map());
  const tellBoth = useMemo<Tell>(
    () => (box, what) => {
      tell(box, what);
      setBoxes((now) => {
        if ((now.get(box) ?? null) === what) return now;
        const others = [...now].filter(([each]) => each !== box);
        return new Map(what === null ? others : [...others, [box, what]]);
      });
    },
    [tell],
  );
  return [new Set(boxes.values()), tellBoth] as const;
}

export const TypedIn = Typing.Provider;

/**
 * `leave` does what leaves the drawer, once asked where something typed would be lost; `within` holds its boxes, and
 * `question` is what asks, drawn after the drawer's rows so none of them moves.
 */
export function useUnsaved() {
  const boxes = useRef(new Map<string, What>());
  const [left, setLeft] = useState<{ readonly what: readonly What[]; readonly go: () => void } | null>(null);
  const tell = useMemo<Tell>(
    () => (box, what) => {
      if (what === null) boxes.current.delete(box);
      else boxes.current.set(box, what);
    },
    [],
  );
  const leave = (go: () => void) => {
    const typed = new Set(boxes.current.values());
    if (typed.size === 0) go();
    else setLeft({ what: WHATS.filter((each) => typed.has(each)), go });
  };
  const within = (children: ReactNode) => <Typing value={tell}>{children}</Typing>;
  const question = left !== null && (
    <ConfirmSheet
      title={copy.unsaved.asks}
      body={copy.unsaved.body(left.what.map((each) => copy.unsaved.of[each]))}
      yes={copy.unsaved.yes}
      no={copy.unsaved.no}
      onYes={() => {
        setLeft(null);
        left.go();
      }}
      onNo={() => {
        setLeft(null);
      }}
    />
  );
  return { leave, within, question };
}
