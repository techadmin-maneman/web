// What the phone's store has stopped doing: each kind of ask, a read or a write of one store, whose last one failed on a
// fresh connection too. Only the same kind of ask answered says otherwise, since a phone can go on reading while it
// keeps nothing.

type Listener = () => void;
type AskAgain = () => Promise<unknown>;

/** Each kind of ask that fails, with the read to ask again; null for a write, which is made again only where it was made. */
const failing = new Map<string, AskAgain | null>();

const listeners = new Set<Listener>();
const readListeners = new Set<Listener>();

const listening =
  (to: Set<Listener>) =>
  (listener: Listener): Listener => {
    to.add(listener);
    return () => {
      to.delete(listener);
    };
  };

const tell = (who: Set<Listener>) => {
  for (const listener of who) listener();
};

/** Whether the phone has stopped reading or keeping something. */
export const isStoreSilent = (): boolean => failing.size > 0;

/** Whether this kind of ask is one of them. */
export const isFailing = (kind: string): boolean => failing.has(kind);

/** The screens say so while it has (apps/tech/src/frame/Banners.tsx). */
export const onStoreSilent = listening(listeners);

/** Called once every read that had failed is answered, so what the phone holds is known again. */
export const onReadAgain = listening(readListeners);

const unread = (): AskAgain[] => [...failing.values()].filter((again) => again !== null);

/** This kind of ask failed. `again` asks a read again; null for a write. */
export function failed(kind: string, again: AskAgain | null): void {
  const said = isStoreSilent();
  failing.set(kind, again);
  if (!said) tell(listeners);
}

let asking = false;

/** The reads that had failed, asked again: the phone has just answered something, and no screen may ask for them. */
async function readAgain(): Promise<void> {
  const left = unread();
  if (asking || left.length === 0) return;
  asking = true;
  for (const again of left) await again().catch(() => undefined);
  asking = false;
}

/** This kind of ask was answered. */
export function answered(kind: string): void {
  const again = failing.get(kind);
  if (failing.delete(kind)) {
    if (!isStoreSilent()) tell(listeners);
    if (again !== null && unread().length === 0) tell(readListeners);
  }
  void readAgain();
}

/** Nothing fails of a store that has just been wiped. */
export function forgetFailures(): void {
  if (!isStoreSilent()) return;
  failing.clear();
  tell(listeners);
}
