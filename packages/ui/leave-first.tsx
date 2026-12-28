// A form that would lose what is typed in it asks before its drawer, or the step it is in, is left: by its Cancel, the
// cross, Escape, a press on Back, or the browser's Back. With nothing typed or chosen every way out goes at once.
//
// Each part of a drawer (./Drawer.tsx, ./DrawerStep.tsx) hands its ways out to `useLeaveFirst`, which asks the form that
// came last in it (`useAsksFirst`).

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react";
import { ConfirmSheet } from "./ConfirmSheet.tsx";
import { DrawerChanged, Held } from "./hold-open.ts";
import { useIsPhone } from "./media.ts";
import { backAfterSheets, enterSheet } from "./sheetHistory.ts";
import { LEAVING } from "./words.ts";

/** What a part's ways out do: a phone's Back, a step at a time; and the cross, Escape and leaving the page. */
export interface Ways {
  readonly onBack: () => void;
  readonly dismiss: () => void;
}

/** Runs `go`, once asked where something would be lost by it. */
type Ask = (go: () => void) => void;

/** The part of a drawer a form is in: what it does as it is left, and where the form says it asks first. */
interface Place {
  readonly ways: RefObject<Ways>;
  readonly add: (ask: Ask) => () => void;
}
export const LeaveFirst = createContext<Place | null>(null);

export function useLeaveFirst(given: Ways) {
  const ways = useRef(given);
  useLayoutEffect(() => {
    ways.current = given;
  });
  return useMemo(() => {
    const forms: Ask[] = [];
    const leave: Ask = (go) => {
      const last = forms.at(-1);
      if (last === undefined) go();
      else last(go);
    };
    const add = (ask: Ask) => {
      forms.push(ask);
      return () => {
        forms.splice(forms.indexOf(ask), 1);
      };
    };
    return {
      place: { ways, add },
      onBack: () => {
        leave(() => {
          ways.current.onBack();
        });
      },
      dismiss: () => {
        leave(() => {
          ways.current.dismiss();
        });
      },
    };
  }, []);
}

/** What is chosen by a press, where the browser says nothing of a change. */
const CHOICES = '[aria-pressed], [aria-checked], [role="option"]';

/** What an element listens for to know that something in it was typed or chosen. */
export const touches = (touch: () => void) => ({
  onInputCapture: touch,
  onChangeCapture: touch,
  onClickCapture: ({ target }: MouseEvent) => {
    if (target instanceof Element && target.closest(CHOICES) !== null) touch();
  },
});

/** While it is touched the form has an entry of its own in the history, so the browser's Back can ask first too. */
function useEntry(place: Place | null, now: RefObject<{ readonly isHeld: boolean; readonly isPhone: boolean }>) {
  const [go, setGo] = useState<(() => void) | null>(null);
  const form = useMemo(() => {
    let leaveHistory: (() => void) | null = null;
    const ask: Ask = (then) => {
      if (leaveHistory === null) then();
      else if (!now.current.isHeld) setGo(() => then);
    };
    const back = () => {
      if (now.current.isPhone) place?.ways.current.onBack();
      else {
        place?.ways.current.dismiss();
        backAfterSheets();
      }
    };
    return {
      ask,
      touch: () => {
        if (place === null) return;
        leaveHistory ??= enterSheet(
          () => undefined,
          () => {
            ask(back);
            return true;
          },
        );
      },
      untouch: () => {
        leaveHistory?.();
        leaveHistory = null;
      },
    };
  }, [place, now]);
  return { go, setGo, ...form };
}

/**
 * Asks before the form this is called in is left with something typed or chosen in it; `asks` says of what, and null
 * where its drawer asks for it, or it is in none. `isUnsure` where it was sent and no answer came. `untouch` once what
 * was typed is kept.
 */
export function useAsksFirst(asks: keyof typeof LEAVING.asks | null, busy: boolean, isUnsure: boolean) {
  const drawer = useContext(LeaveFirst);
  const place = asks === null ? null : drawer;
  const tellDrawer = useContext(DrawerChanged);
  const now = useRef({ isHeld: false, isPhone: false });
  const isHeld = useContext(Held) || busy;
  const isPhone = useIsPhone();
  useLayoutEffect(() => {
    now.current = { isHeld, isPhone };
  });
  const { go, setGo, ask, touch, untouch } = useEntry(place, now);
  useLayoutEffect(() => place?.add(ask), [place, ask]);
  useEffect(() => untouch, [untouch]);
  const box = useRef<Element | null>(null);
  const { listens, changed } = useMemo(
    () => ({
      listens: {
        ...touches(touch),
        onFocusCapture: ({ target }: { readonly target: Element }) => {
          if (target.closest("[data-panel-foot]") === null) box.current = target;
        },
      },
      changed: () => {
        touch();
        tellDrawer();
      },
    }),
    [touch, tellDrawer],
  );
  const question = go !== null && asks !== null && (
    <ConfirmSheet
      title={LEAVING.asks[asks]}
      body={isUnsure ? LEAVING.unsure : undefined}
      yes={LEAVING.yes}
      no={LEAVING.no}
      leaves
      onYes={() => {
        setGo(null);
        untouch();
        go();
      }}
      onNo={() => {
        setGo(null);
        requestAnimationFrame(() => {
          if (box.current instanceof HTMLElement) box.current.focus({ preventScroll: true });
        });
      }}
    />
  );
  return { ask, untouch, listens, changed, question };
}
