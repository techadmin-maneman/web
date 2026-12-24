// What is typed in a step's drawer and not saved yet: each open box tells its drawer, which asks before it is left for
// good, by its cross or for the drawer its foot opens in its place.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { said as copy } from "../content/said.ts";
import type { Language } from "./said.ts";

type Tell = (box: string, language: Language | null) => void;

const Typing = createContext<Tell>(() => undefined);

/** Tells the drawer whether the box this is called in holds other than it opened with. */
export function useTyped(language: Language, typed: string): void {
  const tell = useContext(Typing);
  const box = useId();
  const [first] = useState(typed);
  const isChanged = typed !== first;
  useEffect(() => {
    tell(box, isChanged ? language : null);
    return () => {
      tell(box, null);
    };
  }, [tell, box, isChanged, language]);
}

/** Which languages hold something typed, so their boxes stay as they are while the other is read. */
export function useTypedIn(): readonly [ReadonlySet<Language>, Tell] {
  const tell = useContext(Typing);
  const [boxes, setBoxes] = useState<ReadonlyMap<string, Language>>(new Map());
  const tellBoth = useMemo<Tell>(
    () => (box, language) => {
      tell(box, language);
      setBoxes((now) => {
        if ((now.get(box) ?? null) === language) return now;
        const others = [...now].filter(([each]) => each !== box);
        return new Map(language === null ? others : [...others, [box, language]]);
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
  const boxes = useRef(new Map<string, Language>());
  const [left, setLeft] = useState<{ readonly languages: readonly Language[]; readonly go: () => void } | null>(null);
  const tell = useMemo<Tell>(
    () => (box, language) => {
      if (language === null) boxes.current.delete(box);
      else boxes.current.set(box, language);
    },
    [],
  );
  const leave = (go: () => void) => {
    const languages = new Set(boxes.current.values());
    if (languages.size === 0) go();
    else setLeft({ languages: (["en", "hi"] as const).filter((each) => languages.has(each)), go });
  };
  const within = (children: ReactNode) => <Typing value={tell}>{children}</Typing>;
  const question = left !== null && (
    <ConfirmSheet
      title={copy.unsaved.asks}
      body={copy.unsaved.body(left.languages.map((each) => copy.languages[each]))}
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
