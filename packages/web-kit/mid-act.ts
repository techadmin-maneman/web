// What a page must not be loaded again, left or covered in the middle of: the one list, and the one hold on it. Whatever
// loads a page again by itself asks here first: a new build (./sw-update.ts), a part a release removed
// (./load-or-reload.ts), a tap on the phone's notification (./sw-open.ts). So does the message that offers the new build,
// and every message while someone pays (packages/ui/Messages.tsx).

/**
 * An act under way: a payment, from the press on Pay to its answer; an SOS, until what became of it is read; the camera,
 * one photograph after another; a visit being signed off; a photograph being kept or sent; and any write the API has not
 * answered. Words typed and not sent are the seventh, seen by themselves.
 */
export type Act = "paying" | "sos" | "camera" | "signOff" | "keeping" | "sending";

const MINUTE_MS = 60_000;

/**
 * The longest each may hold the page: one whose end never comes, as a payment window that says nothing, lets it go then.
 * A payment closes itself well before (apps/app/src/booking/checkout.ts). Words typed hold it for as long as they stand
 * in their box.
 */
const LONGEST_MS: Readonly<Record<Act, number>> = {
  paying: 60 * MINUTE_MS,
  sos: 60 * MINUTE_MS,
  camera: 60 * MINUTE_MS,
  signOff: 60 * MINUTE_MS,
  keeping: 10 * MINUTE_MS,
  sending: 5 * MINUTE_MS,
};

const under = new Map<symbol, Act>();
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

/** Says an act is under way, until what this gives back is called, or its longest time is up. */
export function begin(act: Act): () => void {
  const mine = Symbol(act);
  under.set(mine, act);
  tell();
  const end = () => {
    clearTimeout(limit);
    if (under.delete(mine)) tell();
  };
  const limit = setTimeout(end, LONGEST_MS[act]);
  return end;
}

/** `work` with the act under way for as long as it takes, however it ends. */
export async function during<T>(act: Act, work: () => Promise<T>): Promise<T> {
  const ended = begin(act);
  try {
    return await work();
  } finally {
    ended();
  }
}

const isUnder = (...acts: readonly Act[]): boolean => [...under.values()].some((act) => acts.includes(act));

type Box = HTMLInputElement | HTMLTextAreaElement;

/** A search is not lost work, and the others hold no words. */
const NO_WORDS = new Set(["search", "checkbox", "radio", "file", "range", "button", "submit", "hidden"]);

const isBox = (target: EventTarget | null): target is Box =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !NO_WORDS.has(target.type));

/** The boxes typed in; one emptied, or gone from the page as its form was sent or left, holds nothing. */
const typedIn = new Set<Box>();

const hasTyped = (): boolean => [...typedIn].some((box) => box.isConnected && box.value.trim() !== "");

const CHECKS_EVERY_MS = 500;
let watching = false;
let checking: ReturnType<typeof setInterval> | undefined;
let heldWords = false;

function checkTyped(): void {
  for (const box of typedIn) if (!box.isConnected) typedIn.delete(box);
  const holds = hasTyped();
  if (!holds) {
    clearInterval(checking);
    checking = undefined;
  }
  if (holds === heldWords) return;
  heldWords = holds;
  tell();
}

/** Hears what is typed, from the first who asks on. */
function watchTyping(): void {
  if (watching || typeof document === "undefined") return;
  watching = true;
  document.addEventListener(
    "input",
    ({ target }) => {
      if (!isBox(target)) return;
      typedIn.add(target);
      // A form sent or left takes its boxes off the page without a word.
      checking ??= setInterval(checkTyped, CHECKS_EVERY_MS);
    },
    { capture: true },
  );
  // Told once the box's own form has heard it: a page drawn again before that puts back what the form last knew, and
  // the letter is lost.
  window.addEventListener("input", checkTyped);
}

/** Tells `listener` whenever an act begins or ends, or words are first typed or gone; returns the way to stop. */
export function onActs(listener: () => void): () => void {
  watchTyping();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether someone is paying: nothing of ours is drawn over the payment. */
export const isPaying = (): boolean => isUnder("paying");

/** Whether leaving the page now would break off an act, or lose words. A write alone goes on to the API without it. */
const isMidAct = (): boolean => isUnder("paying", "sos", "camera", "signOff", "keeping") || hasTyped();

/** Whether the person is in the middle of something a new version is not offered over; what is over in a moment is not. */
export const isOccupied = (): boolean => isUnder("paying", "sos", "camera", "signOff") || hasTyped();

/** Whether the page can be loaded again and lose nothing. */
export const isFree = (): boolean => under.size === 0 && !hasTyped();

/** What a service worker asks before it sends the page elsewhere (MAY_LEAVE in ./sw-open.ts, which imports nothing). */
const MAY_LEAVE = "mm-may-leave";

/** Answers the app's service worker, for as long as the page is open. */
export function answerTheWorker(): void {
  watchTyping();
  navigator.serviceWorker.addEventListener("message", ({ data, ports }: MessageEvent<{ kind?: unknown } | null>) => {
    if (data?.kind === MAY_LEAVE) ports[0]?.postMessage(!isMidAct());
  });
}

/** Does it now where `free` says it may, else as soon as it may. */
export function whenFree(does: () => void, free: () => boolean = isFree): void {
  if (free()) {
    does();
    return;
  }
  const waiting = setInterval(() => {
    if (!free()) return;
    clearInterval(waiting);
    does();
  }, CHECKS_EVERY_MS);
}
