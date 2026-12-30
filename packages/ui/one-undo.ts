// One Undo at a time (docs/decisions/0474-one-undo-at-a-time.md). A row's Undo sends its record as it
// was, so it may never overlap another act: it is offered until anything else is begun, and while it is on its way
// nothing else begins. Every press of the app passes here, before what was pressed hears it, so no form or list has to
// ask. A write no press began waits in the app's client (packages/web-kit/putting-back.ts).

import { onWriteSent, writesOut } from "./hold-open.ts";
import { hush, saidNow, say, type Said, type Saying, type Undo } from "./say.ts";
import { forgetUndos, isUndoOut, onQuestion, undoBegun, worksRunning } from "./undo-out.ts";
import { readNow } from "./useLoad.ts";
import { onTopmost } from "./useModal.ts";
import { EDITING, ONE_UNCONFIRMED, states, TOO_LATE } from "./words.ts";

/** What begins something when it is pressed; `data-turns` marks a switch's own words. */
const PRESSED =
  "button, summary, [role=option], [role=gridcell], [data-turns], input:is([type=checkbox], [type=radio], [type=button], [type=submit], [type=file])";
/** What only goes somewhere or closes what is open, the message itself, and the way to the SOS, which waits for nothing. */
const HARMLESS = "a, [data-leaves], [data-messages], [data-at-once]";
/** Pressed again as it works, or before it can act, nothing is begun. */
const IDLE = "[aria-busy=true], [aria-disabled=true]";
/** A list of choices takes Enter and Space with no click; the box that searches one takes Enter alone. */
const CHOOSES: Readonly<Record<string, string>> = {
  Enter: "[role=listbox], [role=option], [role=combobox]",
  " ": "[role=listbox], [role=option]",
};

let begun = 0;

/** Something is begun: what a row said goes, its Undo with it, and never lies over a question. */
function actBegun(isQuestion = false): void {
  if (isUndoOut() && !isQuestion) return;
  begun += 1;
  takeDown(isQuestion);
}

function takeDown(isQuestion: boolean): void {
  const said = saidNow();
  // Why an Undo was refused is still to be read, but for a question it would cover.
  if (said === null || (said.passing !== true && said.undo === undefined)) return;
  if (isQuestion || said.tone !== "failed" || said.undo !== undefined) hush(said);
}

/**
 * Asked as a row's save begins, in its own work: whether nothing else was under way, and, asked again as it ends, whether
 * nothing has begun since. Else an act still reading could send what it read over the Undo.
 */
export function nothingElse(): () => boolean {
  const isAlone = () => worksRunning() <= 1 && !writesOut();
  const [at, wasAlone] = [begun, isAlone()];
  return () => wasAlone && begun === at && isAlone();
}

/** How long an Undo may be pressed, whatever points at it: much later, it could go over what somebody has changed since. */
const UNDO_MS = 60_000;

/** Puts a value back: null once it has, or why it could not. */
export type PutBack = () => Promise<string | null>;

/**
 * Asked as a save begins, in its own work: what it gives back says the save is kept, with Undo where `back` is given and
 * nothing else was under way. A refusal is said by `label`, and one offered again keeps to the same minute. `words` may be
 * given again as it is kept, by what it came to.
 */
export function sayKept(label: string, asked: string = EDITING.saved): (back: Undo | null, words?: string) => void {
  const mayUndo = nothingElse();
  return (back, words = asked) => {
    if (back === null || !mayUndo()) {
      say({ words, passing: true });
      return;
    }
    const until = Date.now() + UNDO_MS;
    const inTime =
      (undo: Undo): Undo =>
      async () => {
        // A computer asleep runs no clock: the time is read again.
        const refused = Date.now() > until ? TOO_LATE : await undo();
        if (refused === null) return null;
        if (typeof refused === "string") return `${label}: ${refused}`;
        return { words: `${label}: ${refused.words}`, undo: inTime(refused.undo) };
      };
    const said = say({ words, undo: inTime(back), passing: true });
    window.setTimeout(() => {
      if (!isUndoOut()) hush(said);
    }, UNDO_MS);
  };
}

function begins(event: Event): boolean {
  const { target, type } = event;
  if (!(target instanceof Element)) return false;
  const pressed = target.closest(`${PRESSED}, ${HARMLESS}`);
  if (pressed?.matches(HARMLESS) === true || target.closest("[data-messages]") !== null) return false;
  if (type === "click") return pressed !== null && (isUndoOut() || !pressed.matches(IDLE));
  if (type === "change") return target.matches("select, input[type=file]");
  if (event instanceof KeyboardEvent) {
    const chooses = CHOOSES[event.key];
    return chooses !== undefined && !event.isComposing && target.closest(chooses) !== null;
  }
  return true;
}

function heard(event: Event): void {
  if (!begins(event)) return;
  if (!isUndoOut()) actBegun();
  // Refused, a choice made or a file dropped would leave its box and the page apart: its write waits instead.
  else if (event.type !== "change" && event.type !== "drop") {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

/** Hears the whole window until what it gives back is called: ./Messages.tsx starts it, which each app draws once. */
function hearActs(): () => void {
  const types = ["click", "submit", "keydown", "change", "drop"];
  for (const type of types) window.addEventListener(type, heard, true);
  const openNow = () => new Set(document.querySelectorAll("dialog[open]"));
  let open = openNow();
  // A dialog newly open may be a question, opened by an answer or the address with no press of its own.
  const stopOpening = onTopmost(() => {
    const now = openNow();
    if ([...now].some((each) => !open.has(each))) actBegun();
    open = now;
  });
  const stopWriting = onWriteSent(() => {
    if (!isUndoOut()) takeDown(false);
  });
  const stopAsking = onQuestion(() => {
    actBegun(true);
  });
  // Its clock stands still while the page is hidden, so the way back goes with the page.
  const left = () => {
    const said = saidNow();
    if (document.visibilityState === "hidden" && !isUndoOut() && said?.undo !== undefined) hush(said);
  };
  document.addEventListener("visibilitychange", left);
  return () => {
    for (const type of types) window.removeEventListener(type, heard, true);
    document.removeEventListener("visibilitychange", left);
    stopOpening();
    stopWriting();
    stopAsking();
    // The app has gone, a session's end say: what it left on its way holds nothing in the next.
    forgetUndos();
  };
}

const UNREAD = "unread";

/**
 * What is on screen may be from before the Undo: said until the same reads, asked again, are answered. Never in place of
 * an Undo still to be tried again, which reads them too.
 */
function sayUnread(words: string): void {
  const now = saidNow();
  if (now?.key === UNREAD || now?.undo !== undefined) return;
  const sayAgain = () => {
    sayUnread(words);
  };
  const again = async () => {
    const isRead = await readNow(sayAgain);
    hush(said);
    if (!isRead) sayAgain();
  };
  const said = say({
    words,
    tone: "failed",
    again: () => void again(),
    lasts: true,
    passing: true,
    key: UNREAD,
  });
}

/** `sends` runs an Undo: the app's client's `anew`, where a write may be answered for by an earlier one's key. */
async function putBack(said: Said, sends: Sends, unread: () => string): Promise<void> {
  const { undo } = said;
  if (undo === undefined) return;
  const ended = undoBegun();
  const notRead = () => {
    sayUnread(unread());
  };
  // One that breaks may have been sent all the same.
  const refused = await sends(async () => undo()).catch(() => ONE_UNCONFIRMED);
  const reads = said.here === true ? Promise.resolve(true) : readNow(notRead);
  const isRead = await reads.finally(ended);
  // Said even where another message has taken its place: what they asked for was not done.
  if (refused !== null) {
    const why = typeof refused === "string" ? { words: refused } : refused;
    say({ ...why, tone: "failed", key: said.key, passing: true });
  } else {
    hush(said);
    if (!isRead) notRead();
  }
}

type Undone = ReturnType<NonNullable<Saying["undo"]>>;
type Sends = (undo: () => Undone) => Undone;

type Saves = <T>(save: () => Promise<T>) => Promise<T>;

let fresh: Saves = (save) => save();
/** Runs a row's save under a new key, where the app's client keeps the keys of lost writes. */
export const savesFresh: Saves = (save) => fresh(save);

/**
 * An app's Undo, made once and given to `Messages`: only an app that offers one loads this. `saves` runs a row's Save:
 * the client's `fresh`. `unread` is what it says where what is on screen could not be read again.
 */
export function oneUndo(sends: Sends, saves?: Saves, unread = (): string => states.failed) {
  if (saves !== undefined) fresh = saves;
  return { hears: hearActs, puts: (said: Said) => putBack(said, sends, unread) };
}
