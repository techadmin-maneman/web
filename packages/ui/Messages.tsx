// The one message at the foot of the window (./say.ts), drawn once in each app: what was done, or what failed, and one
// button where there is something to do about it. Over everything, above the app's bars (--toast-lift): it stands in the
// dialog on top, since a modal dialog leaves the page beneath it inert, and moves when one opens or closes.
//
// It goes by itself, but not while a pointer or the keyboard is on it or the page is out of sight, and it can be swiped
// away, or sent away with Escape from its button. It never takes the keyboard: its button is reached with Tab after the
// page's own controls.
//
// While its Undo is on its way nothing else of the app begins, and what is on screen is read again before it has ended
// (./one-undo.ts). `runsUndo` is how the app's client sends it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { GLYPHS, ICONS } from "@maneman/brand/icons";
import { isOccupied, isPaying, onActs } from "@maneman/web-kit/mid-act";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button.tsx";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { ACTS, BOXES, liesOverBox, makeRoom, standClear, takeRoomBack } from "./message-place.ts";
import { forgetSaid, hearSaid, hush, onSaid, saidNow, say, type Said } from "./say.ts";
import { typeLook } from "./type.ts";
import { undoBegun } from "./undo-out.ts";
import { onTopmost, topmost } from "./useModal.ts";
import { readNow } from "./useLoad.ts";
import { useSwipeAway } from "./useSwipeAway.ts";
import { SAID, states, withoutRetry } from "./words.ts";
import styles from "./messages.module.css";

/** How long a message stays: one to read, one with a button to press, and one that failed. */
const STAYS_MS = 6000;
const STAYS_TO_PRESS_MS = 8000;
const STAYS_FAILED_MS = 12_000;

/** As long as it is seen going (--duration-quick). */
const GOES_MS = 160;

/** A message moved to another dialog this soon after it was said may not have been read out yet, so it is read there. */
const HEARD_MS = 1000;

function staysFor(said: Said): number | null {
  if (said.stays || said.lasts === true) return null;
  if (said.tone === "failed") return STAYS_FAILED_MS;
  const toPress = said.undo ?? said.again ?? said.action;
  return toPress === undefined ? STAYS_MS : STAYS_TO_PRESS_MS;
}

/**
 * Drawn over whatever is open already, in the browser's top layer, for as long as it holds a message; a browser without
 * one draws it over the page.
 */
function raise(host: HTMLElement): void {
  if (typeof host.showPopover !== "function") return;
  const isUp = host.dataset.up !== undefined;
  if (host.childElementCount > 0 && !isUp) {
    host.showPopover();
    host.dataset.up = "";
  }
  if (host.childElementCount === 0 && isUp) lower(host);
}

function lower(host: HTMLElement): void {
  if (host.dataset.up === undefined) return;
  host.hidePopover();
  delete host.dataset.up;
}

/**
 * The one element messages are drawn in, moved whole to the dialog on top, or to the page's end with none open, so what
 * it holds keeps its place and its clock. `moved` counts the moves. A dialog takes the keyboard as it opens, and gives it
 * back to what opened it as it closes (./useModal.ts). `covered` is whether it stands in one.
 */
function useHost() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [moved, setMoved] = useState(0);
  const [covered, setCovered] = useState(false);
  useLayoutEffect(() => {
    hearSaid();
    const made = document.createElement("div");
    made.className = styles.region ?? "";
    made.popover = "manual";
    made.dataset.messages = "";
    const stand = () => {
      const on = topmost() ?? document.body;
      if (made.parentElement === on) return;
      lower(made);
      on.append(made);
      raise(made);
      setMoved((times) => times + 1);
      setCovered(on !== document.body);
    };
    stand();
    setHost(made);
    const stop = onTopmost(stand);
    return () => {
      stop();
      made.remove();
      forgetSaid();
    };
  }, []);
  return { host, moved, covered };
}

const onHidden = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => {
    document.removeEventListener("visibilitychange", listener);
  };
};
const isHidden = () => document.visibilityState === "hidden";

/** Whether a pointer or the keyboard is on it. A move to another dialog leaves the pointer behind. */
function useAttended(moved: number) {
  const [pointed, setPointed] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  return {
    attended: pointed === moved || focused,
    listens: {
      onPointerEnter: () => {
        setPointed(moved);
      },
      onPointerLeave: () => {
        setPointed(null);
      },
    },
    setFocused,
  };
}

/** The keyboard back where it came from, as the message it was on goes. */
function useHandBack(box: RefObject<HTMLElement | null>, leaving: boolean) {
  const from = useRef<EventTarget | null>(null);
  useLayoutEffect(() => {
    const shown = box.current;
    const handBack = () => {
      if (shown?.contains(document.activeElement) !== true) return;
      if (from.current instanceof HTMLElement && from.current.isConnected) from.current.focus();
    };
    if (leaving) handBack();
    return handBack;
  }, [box, leaving]);
  return (event: FocusEvent) => {
    if (box.current?.contains(event.relatedTarget) !== true) from.current = event.relatedTarget;
  };
}

export interface MessagesWords {
  readonly undo: string;
  readonly again: string;
}

/** How an app runs an Undo: its client's `anew`, where a write may be answered for by an earlier one's key. */
type RunsUndo = (undo: () => Promise<string | null>) => Promise<string | null>;

/** What is on screen may be from before the Undo: said, with the same reads to ask again. */
function sayUnread(): void {
  const again = async () => {
    if (!(await readNow())) sayUnread();
  };
  say({ words: states.failed, tone: "failed", again: () => void again(), passing: true });
}

/** Its one button: Undo, which waits for its answer, or Try again, or what the message itself names. */
function Act({
  said,
  words,
  busy,
  setBusy,
  pressed,
  runsUndo,
}: {
  readonly runsUndo: RunsUndo;
  readonly said: Said;
  readonly words: MessagesWords;
  readonly busy: boolean;
  readonly setBusy: (busy: boolean) => void;
  /** The last message whose button was pressed: kept above this, so it is pressed once wherever it stands. */
  readonly pressed: RefObject<number | null>;
}) {
  const { undo, again, action } = said;
  const once = (does: () => void) => () => {
    if (pressed.current === said.nth) return;
    pressed.current = said.nth;
    does();
  };
  const putBack = async (put: () => Promise<string | null>) => {
    setBusy(true);
    const ended = undoBegun();
    const [refused, isRead] = await runsUndo(async () => put())
      .then(async (why) => [why, await readNow()] as const)
      .finally(ended);
    setBusy(false);
    // Said even where another message has taken its place: what they asked for was not done.
    if (refused !== null) say({ words: refused, tone: "failed", key: said.key, passing: true });
    else {
      hush(said);
      if (!isRead) sayUnread();
    }
  };
  const press = (does: () => void) =>
    once(() => {
      hush(said);
      does();
    });
  if (undo !== undefined) {
    return (
      <Button variant="onNavy" size="small" className={styles.act} busy={busy} onClick={once(() => void putBack(undo))}>
        {words.undo}
      </Button>
    );
  }
  const other = action ?? (again === undefined ? undefined : { label: words.again, onPress: again });
  if (other === undefined) return null;
  return (
    <Button variant="onNavy" size="small" className={styles.act} onClick={press(other.onPress)}>
      {other.label}
    </Button>
  );
}

/**
 * A panel's own button pressed, or a box taken up in one it lies over: what was said before gives way, or it would hide
 * the box that press marks, why it was refused, or what is being typed. One with Undo stays, its only way back.
 */
function useGivesWay(box: RefObject<HTMLElement | null>, said: Said): void {
  const gives = !said.stays && said.lasts !== true && said.undo === undefined;
  useEffect(() => {
    if (!gives) return undefined;
    const toPress = ({ target }: Event) => {
      if (target instanceof Element && target.closest(ACTS) !== null) hush(said);
    };
    const toBox = ({ target }: Event) => {
      const panel = target instanceof Element && target.matches(BOXES) ? target.closest("dialog") : null;
      if (panel !== null && liesOverBox(box.current, panel)) hush(said);
    };
    window.addEventListener("click", toPress, { capture: true });
    window.addEventListener("focusin", toBox);
    return () => {
      window.removeEventListener("click", toPress, { capture: true });
      window.removeEventListener("focusin", toBox);
    };
  }, [box, said, gives]);
}

/** Escape while the keyboard is on it sends it away, and is the message's alone: the panel it stands in stays open. */
function useEscape(box: RefObject<HTMLElement | null>, said: Said, busy: boolean): void {
  useEffect(() => {
    const shown = box.current;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) hush(said);
    };
    shown?.addEventListener("keydown", escape);
    return () => {
      shown?.removeEventListener("keydown", escape);
    };
  }, [box, said, busy]);
}

function iconOf(said: Said): string {
  if (said.tone === "failed") return GLYPHS.wrong;
  return said.stays ? ACTION_ICONS.refreshCw : ICONS.tick;
}

function Message(props: {
  readonly said: Said;
  readonly leaving: boolean;
  readonly moved: number;
  readonly words: MessagesWords;
  readonly runsUndo: RunsUndo;
}) {
  const { said, leaving, moved, words, runsUndo } = props;
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const pressed = useRef<number | null>(null);
  const { attended, listens, setFocused } = useAttended(moved);
  const cameFrom = useHandBack(box, leaving);
  const hidden = useSyncExternalStore(onHidden, isHidden, isHidden);
  const away = () => {
    hush(said);
  };
  // While Undo is on its way it stays: what comes of it is still to be said.
  const swipes = useSwipeAway(box, busy ? null : away);

  const stays = staysFor(said);
  const waits = attended || hidden || busy;
  useEffect(() => {
    if (stays === null || waits) return undefined;
    const gone = window.setTimeout(() => {
      hush(said);
    }, stays);
    return () => {
      window.clearTimeout(gone);
    };
  }, [said, stays, waits]);

  useGivesWay(box, said);
  useEscape(box, said, busy);

  // Read out once: again where it lands only if it moved before it can have been heard.
  const [first] = useState(() => ({ moved, at: Date.now() }));
  const [heard, setHeard] = useState(false);
  if (!heard && moved !== first.moved && Date.now() - first.at > HEARD_MS) setHeard(true);

  const role = said.tone === "failed" ? "alert" : "status";
  return (
    <div
      ref={box}
      className={typeLook("secondary", styles.message)}
      data-ground="ink"
      data-going={leaving ? "" : undefined}
      inert={leaving}
      {...listens}
      {...swipes}
      onFocus={(event) => {
        cameFrom(event);
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
      }}
    >
      <div
        key={said.nth}
        className={styles.said}
        role={leaving ? undefined : role}
        aria-live={heard ? "off" : undefined}
        aria-hidden={leaving ? true : undefined}
      >
        <span className={classes(styles.icon, said.tone === "failed" && styles.failed)}>
          <Icon d={iconOf(said)} size="sm" />
        </span>
        <span className={styles.words}>
          {said.again === undefined ? said.words : withoutRetry(said.words, words.again)}
        </span>
        {/* A new button where it moves: a dialog that opened with the keyboard on it would hand the keyboard back to a
            button inside itself. */}
        <Act key={moved} {...{ said, words, busy, setBusy, pressed, runsUndo }} />
      </div>
    </div>
  );
}

/**
 * What may be drawn now of what is said. A new version waits until nothing is open and nothing under way: never over an
 * SOS, the camera, a question or a form with words in it. Over a payment nothing is drawn at all: what was said before it
 * is over, and what is said during it waits for its answer.
 */
function useDrawable(said: Said | null, covered: boolean): Said | null {
  const paying = useSyncExternalStore(onActs, isPaying, isPaying);
  const occupied = useSyncExternalStore(onActs, isOccupied, isOccupied);
  useLayoutEffect(() => {
    const before = saidNow();
    if (paying && before?.stays === false) hush(before);
  }, [paying]);
  if (paying) return null;
  return said?.stays === true && (covered || occupied) ? null : said;
}

const OWN_WORDS: MessagesWords = { undo: SAID.undo, again: SAID.again };

/** `words` where the app says its Undo and Try again itself, in the reader's language. */
export function Messages({
  words = OWN_WORDS,
  runsUndo = (undo) => undo(),
  hears,
}: {
  readonly words?: MessagesWords;
  readonly runsUndo?: RunsUndo;
  /** `hearActs` (./one-undo.ts), from an app that offers an Undo: another has no need to load it. */
  readonly hears?: () => () => void;
}) {
  const said = useSyncExternalStore(onSaid, saidNow, saidNow);
  const { host, moved, covered } = useHost();
  useEffect(() => hears?.(), [hears]);
  const now = useDrawable(said, covered);
  // What was said last, seen going once nothing is.
  const [shown, setShown] = useState(now);
  if (now !== null && now !== shown) setShown(now);
  const leaving = now === null && shown !== null;
  useEffect(() => {
    if (!leaving) return undefined;
    const gone = window.setTimeout(() => {
      setShown(null);
    }, GOES_MS);
    return () => {
      window.clearTimeout(gone);
    };
  }, [leaving]);
  useLayoutEffect(() => {
    if (host === null) return undefined;
    raise(host);
    const on = host.parentElement;
    if (now === null || on === null) return undefined;
    const place = () => {
      standClear(host);
      if (now.stays) makeRoom(host);
    };
    place();
    // A sheet grows as what it holds is read, or a refusal is said in it; a page's foot comes, goes and says what it waits
    // for.
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    sized?.observe(on);
    // The message too, as its words are set larger or its typeface arrives.
    sized?.observe(host);
    const changed = new MutationObserver(place);
    changed.observe(on, { childList: true, characterData: true, subtree: true });
    return () => {
      sized?.disconnect();
      changed.disconnect();
      takeRoomBack();
    };
  }, [host, now, shown, moved]);
  if (host === null || shown === null) return null;
  return createPortal(<Message key={shown.key} said={shown} {...{ leaving, moved, words, runsUndo }} />, host);
}
