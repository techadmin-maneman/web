// What is typed in a drawer and not saved yet: each open box tells its drawer, which asks before it is lost: as
// the drawer is left, by its cross, by Back or for the drawer its foot opens in its place, or by Escape in the box.

import { AskFirst, type Standing } from "@maneman/ui/ask-first";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Held } from "@maneman/ui/hold-open";
import { useIsPhone } from "@maneman/ui/media";
import { backAfterSheets, enterSheet } from "@maneman/ui/sheetHistory";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { said as copy } from "../content/said.ts";

/** What a box holds: a new step's name, the words in a language, a part of a call both share, or of a kind of call. */
type What = keyof typeof copy.unsaved.of | "choices";
const WHATS = [
  "name",
  "en",
  "hi",
  "brief",
  "answer",
  "line",
  "list",
  "number",
  "tries",
  "why",
  "note",
  "part",
  "choices",
] as const satisfies readonly What[];

type Tell = (box: string, what: What | null) => void;

const Typing = createContext<Tell>(() => undefined);

/** Tells the drawer whether the box this is called in holds other than it opened with; `id` is the box's in a row. */
export function useTyped(what: What, typed: string, id?: string): void {
  const tell = useContext(Typing);
  const own = useId();
  const box = id ?? own;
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

interface Left {
  readonly what: readonly What[];
  readonly go: () => void;
}

/** The question itself, drawn in the drawer, which tells `isHeld` whether anything in it is on its way. */
function Question(props: {
  readonly left: Left | null;
  readonly isHeld: RefObject<boolean>;
  readonly isUnsure: boolean;
  readonly onAnswer: () => void;
  /** The step open over the drawer, whose box has the keyboard again on No. */
  readonly step: RefObject<Standing | null>;
}) {
  const { left, isHeld, isUnsure, onAnswer, step } = props;
  const held = useContext(Held);
  useLayoutEffect(() => {
    isHeld.current = held;
  });
  if (left === null) return null;
  const typed = left.what.flatMap((each) => (each === "choices" ? [] : [copy.unsaved.of[each]]));
  const [choices, body] = isUnsure
    ? [copy.unsaved.choicesUnsure, copy.unsaved.unsure]
    : [copy.unsaved.choices, copy.unsaved.body];
  return (
    <ConfirmSheet
      title={copy.unsaved.asks}
      body={typed.length === 0 ? choices : body(typed)}
      yes={copy.unsaved.yes}
      no={copy.unsaved.no}
      leaves
      onYes={() => {
        onAnswer();
        left.go();
      }}
      onNo={() => {
        onAnswer();
        step.current?.resume();
      }}
    />
  );
}

/**
 * `leave` does what leaves the drawer, once asked where something typed would be lost; `within` holds its boxes, and
 * `question` is what asks, drawn after the drawer's rows so none of them moves. `closes` closes the drawer, and the
 * `close` given back does so once asked, as its cross and Escape do. `isUnsure`: it was sent, and may have been saved.
 */
export function useUnsaved(closes: () => void, isUnsure = false) {
  const closing = useRef(closes);
  const isPhone = useIsPhone();
  const backClosesOnly = useRef(isPhone);
  useLayoutEffect(() => {
    closing.current = closes;
    backClosesOnly.current = isPhone;
  });
  const isHeld = useRef(false);
  const [left, setLeft] = useState<Left | null>(null);
  const step = useRef<Standing | null>(null);
  const [inStep, setInStep] = useState(false);
  const { tell, leave, stands } = useMemo(() => {
    const boxes = new Map<string, What>();
    let leaveHistory: (() => void) | null = null;
    const ask = (typed: Iterable<What>, go: () => void) => {
      const whats = new Set(typed);
      if (whats.size === 0) go();
      else setLeft({ what: WHATS.filter((each) => whats.has(each)), go });
    };
    const leaveAll = (go: () => void) => {
      ask(boxes.values(), go);
    };
    // Back leaves the page, and the drawer with it; on a phone it closes the drawer alone, or the step open in it. While
    // something is typed it has an entry of its own to step off, so it can ask first; while something is on its way it
    // does nothing, as the cross does.
    const onBack = () => {
      if (!isHeld.current) {
        leaveAll(() => {
          if (backClosesOnly.current && step.current !== null) {
            step.current.close();
            return;
          }
          closing.current();
          if (!backClosesOnly.current) backAfterSheets();
        });
      }
      return true;
    };
    return {
      leave: leaveAll,
      tell: (box: string, what: What | null) => {
        if (what === null) boxes.delete(box);
        else boxes.set(box, what);
        if (boxes.size > 0) leaveHistory ??= enterSheet(() => undefined, onBack);
        else {
          leaveHistory?.();
          leaveHistory = null;
        }
      },
      stands: (standing: Standing) => {
        step.current = standing;
        setInStep(true);
        return () => {
          step.current = null;
          setInStep(false);
        };
      },
    };
  }, []);
  const asked = (
    <Question
      left={left}
      isHeld={isHeld}
      isUnsure={isUnsure}
      onAnswer={() => {
        setLeft(null);
      }}
      step={step}
    />
  );
  const within = (children: ReactNode) => (
    <Typing value={tell}>
      <AskFirst value={{ leave, stands, question: asked }}>{children}</AskFirst>
    </Typing>
  );
  // A step stands over the drawer, whose foot is not seen then: it draws the question in its own.
  const question = inStep ? null : asked;
  const close = () => {
    leave(closes);
  };
  return { leave, close, within, question };
}
