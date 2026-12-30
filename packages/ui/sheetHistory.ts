// An open sheet's own entry in the browser's history, so Back closes the sheet
// instead of leaving the page under it. The entry keeps the page's address and
// carries the page's state with the sheet's number beside it. It is taken out again as the sheet leaves the
// page, unless a sheet drawn in its place takes it over, or a move to another
// page has taken its place.

const MARK = "sheet";

/** How long a move, or a sheet opening, waits for a sheet's entry to go, should the browser never say it has. */
export const WAIT_MS = 500;

let lastNumber = 0;
const openSheets = new Set<number>();
let steppingBack: Promise<void> | null = null;

/** What the entry shown keeps, by name. */
export function entryState(): Readonly<Record<string, unknown>> {
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
}

/** The number of the sheet whose entry the history is at; null at any other entry. */
function sheetAt(): number | null {
  const number = entryState()[MARK];
  return typeof number === "number" ? number : null;
}

/** True at an entry a sheet put in the history. */
export const atSheetEntry = (): boolean => sheetAt() !== null;

/** Whether the entry shown is that of a sheet no longer drawn. */
function atLeftEntry(): boolean {
  const number = sheetAt();
  return number !== null && !openSheets.has(number);
}

/**
 * Steps back off a sheet's entry, and off that of each sheet beneath it that left the page with it, remembering it is
 * doing so until the browser says it has.
 */
function stepBack(): void {
  steppingBack = new Promise((resolve) => {
    let timer = 0;
    const done = () => {
      window.removeEventListener("popstate", stepped);
      window.clearTimeout(timer);
      steppingBack = null;
      resolve();
    };
    const step = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(done, WAIT_MS);
      window.history.back();
    };
    const stepped = () => {
      if (atLeftEntry()) step();
      else done();
    };
    window.addEventListener("popstate", stepped);
    step();
  });
}

/** Runs `change` once no sheet's entry is still being taken out, so that step back cannot undo the change. */
export function afterSheets(change: () => void): void {
  if (steppingBack === null) change();
  else void steppingBack.then(change);
}

/**
 * Runs `change` at the page's own entry, once any left by a sheet no longer drawn is stepped off: a page read again with
 * a sheet open stands on one, and so does a Forward to a sheet that has closed.
 */
export function pastLeftSheets(change: () => void): void {
  if (steppingBack === null && atLeftEntry()) stepBack();
  afterSheets(change);
}

/** Goes Back for a person whose Back a sheet kept, once the sheets now closing have gone and their entries with them. */
export function backAfterSheets(): void {
  window.setTimeout(() => {
    afterSheets(() => {
      window.history.back();
    });
  });
}

/** Puts sheet `number`'s entry in the history: the one a sheet that has left the page put there, or a new one. */
function putEntry(number: number): void {
  const left = sheetAt();
  const state = { ...entryState(), [MARK]: number };
  if (left !== null && !openSheets.has(left)) window.history.replaceState(state, "");
  else window.history.pushState(state, "");
}

/**
 * Gives an open sheet its entry in the history, once any sheet's entry on its way out has gone. `onBack` runs when
 * Back steps off it; while `stays` says so, the sheet stays instead, with its entry put back. Call the answer as the
 * sheet leaves the page.
 */
export function enterSheet(onBack: () => void, stays: () => boolean = () => false): () => void {
  // Higher than any in the history, those a page read again finds there included: a higher one is a sheet over this one.
  lastNumber = Math.max(lastNumber, sheetAt() ?? 0) + 1;
  const number = lastNumber;
  openSheets.add(number);
  let page = "";
  let inHistory = false;

  const onPop = () => {
    // At its own entry, or at one put over it since: what was stepped off stood higher.
    if (!inHistory || (sheetAt() ?? 0) >= number) return;
    // A move to another page took the entry's place: the page goes, and the sheet with it.
    const moved = window.location.href !== page;
    if (!moved && stays()) {
      putEntry(number);
      return;
    }
    inHistory = false;
    if (!moved) onBack();
  };
  afterSheets(() => {
    if (!openSheets.has(number)) return;
    page = window.location.href;
    putEntry(number);
    inHistory = true;
    window.addEventListener("popstate", onPop);
  });

  return () => {
    openSheets.delete(number);
    window.removeEventListener("popstate", onPop);
    // Once this render is over, so that a sheet drawn in this one's place can take the entry first.
    queueMicrotask(() => {
      if (steppingBack === null && sheetAt() === number) stepBack();
    });
  };
}
