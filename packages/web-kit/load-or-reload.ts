import { isFree, whenFree } from "./mid-act.ts";

/** Says a part did not load, with the way to try again, until what it gives back is called. */
type SaysStuck = (again: () => void) => () => void;

const none = (): void => undefined;

/**
 * Fetches a part of an app's code that loads when it is first opened. A page left open across a release asks for a
 * file that release removed, so the page loads again, on the new release; once only, so a file that fails for any
 * other reason is not asked for in a loop. In the middle of something (./mid-act.ts) what is open stays, `saysStuck`
 * says the part did not load, with a way to try it again, and the page loads again as soon as that is done.
 */
export function loadOrReload<Module>(load: () => Promise<Module>, saysStuck: SaysStuck = () => none): Promise<Module> {
  return load().catch((error: unknown) => {
    if (!isFree()) return stuck(load, saysStuck, error);
    if (!reloadedLately()) window.location.reload();
    throw error;
  });
}

/** The part once a second try brings it, or its failure once the page is free and was loaded again for one lately. */
function stuck<Module>(load: () => Promise<Module>, saysStuck: SaysStuck, error: unknown): Promise<Module> {
  return new Promise((resolve, reject) => {
    let hasCome = false;
    let unsay = none;
    const again = () => {
      load().then((module) => {
        hasCome = true;
        unsay();
        resolve(module);
      }, says);
    };
    const says = () => {
      unsay();
      unsay = saysStuck(again);
    };
    says();
    whenFree(() => {
      if (hasCome) return;
      unsay();
      if (reloadedLately()) reject(error instanceof Error ? error : new Error("A part of the app did not load"));
      else window.location.reload();
    });
  });
}

const MARK = "mm-reloaded-for-code";
const LATELY_MS = 60_000;

/** Whether this tab was loaded again for a missing file in the last minute, marking it so if not. */
function reloadedLately(): boolean {
  try {
    const at = Number(sessionStorage.getItem(MARK) ?? 0);
    if (Date.now() - at < LATELY_MS) return true;
    sessionStorage.setItem(MARK, String(Date.now()));
  } catch {
    // Storage refused, as in a private window: loaded again all the same.
  }
  return false;
}
