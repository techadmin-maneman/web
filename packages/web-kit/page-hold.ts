// A page that must not be loaded again yet: something on its way, or not yet read, would be lost with it, as a
// technician's SOS is. What loads a page by itself, a new build (./sw-update.ts) or a file a release removed
// (./load-or-reload.ts), waits until it is let go.

let held = false;
const waiting = new Set<() => void>();

/** Whether the page is held now. */
export const pageHeld = (): boolean => held;

/** Holds the page, or lets it go. Set as that changes. */
export function holdPage(now: boolean): void {
  held = now;
  if (held) return;
  const acts = [...waiting];
  waiting.clear();
  for (const act of acts) act();
}

/** Runs `act` now, or once the page is let go; the same one asked for twice runs once. */
export function whenLetGo(act: () => void): void {
  if (held) waiting.add(act);
  else act();
}
