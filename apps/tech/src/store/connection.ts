// One connection to the phone's store, and what is still waiting on it. A store answers in the order it was asked, so
// how long the oldest ask has waited says whether the connection still answers. Once it does not, or refuses an ask,
// everything on it is given up together and in that order: asked again on a fresh one, an older write never lands over
// a newer.

/** The phone's store did not answer in its time. */
export class StoreSilent extends Error {
  constructor() {
    super("the phone’s storage did not answer");
    this.name = "StoreSilent";
  }
}

/** Asked of a connection another ask's refusal ended: nothing was wrong with this one. */
export class GivenUp extends Error {
  constructor() {
    super("the connection was given up");
    this.name = "GivenUp";
  }
}

/** A write the phone has no room for: an answer, so the connection stands. */
export const isNoRoom = (error: unknown) => error instanceof DOMException && error.name === "QuotaExceededError";

/** What was asked for, or StoreSilent once its time is up. */
export function within<T>(work: Promise<T>, patience: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new StoreSilent());
    }, patience);
    const settled = () => {
      clearTimeout(timer);
    };
    work.then(resolve, reject).finally(settled);
  });
}

/** An ask under way: its transaction, and what it answers. */
export interface Asked<T> {
  readonly transaction: IDBTransaction;
  readonly work: Promise<T>;
}

/** One ask still waiting: how long it has once it is the oldest, and what ends it unanswered. */
interface Waiting {
  readonly patience: number;
  readonly end: (why: Error) => void;
}

export interface Connection {
  readonly db: IDBDatabase;
  /** What an ask answers; its refusal, GivenUp for another's, or StoreSilent once the connection says nothing. */
  readonly answered: <T>(begin: () => Asked<T>, patience: number) => Promise<T>;
}

/** `onGivenUp` hears of it before anything that was waiting does, so whatever is asked next is asked of a fresh one. */
export function connectionTo(db: IDBDatabase, onGivenUp: () => void): Connection {
  const waiting = new Set<Waiting>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;

  /** Lets go of the connection and of everything waiting on it, so none of that can land late. */
  const giveUp = (why: (ask: Waiting) => Error) => {
    clearTimeout(timer);
    const left = [...waiting];
    waiting.clear();
    over = true;
    onGivenUp();
    for (const ask of left) ask.end(why(ask));
    db.close();
  };

  /** The oldest ask's time, from when those before it were answered: a photograph being written holds up the next. */
  const watch = () => {
    clearTimeout(timer);
    const [oldest] = waiting;
    if (oldest === undefined) return;
    timer = setTimeout(() => {
      giveUp(() => new StoreSilent());
    }, oldest.patience);
  };

  const answered = <T>(begin: () => Asked<T>, patience: number): Promise<T> =>
    new Promise((resolve, reject) => {
      if (over) {
        reject(new GivenUp());
        return;
      }
      let transaction: IDBTransaction | null = null;
      const ask: Waiting = {
        patience,
        end: (why) => {
          reject(why);
          try {
            transaction?.abort();
          } catch {
            // It had ended already.
          }
        },
      };
      const done = () => {
        const [oldest] = waiting;
        if (waiting.delete(ask) && oldest === ask) watch();
      };
      const refused = (error: unknown) => {
        // Given up already: what its transaction says of being ended is no news.
        if (!waiting.has(ask)) return;
        const why = error instanceof Error ? error : new Error(String(error));
        if (isNoRoom(error)) {
          done();
          reject(why);
        } else giveUp((each) => (each === ask ? why : new GivenUp()));
      };
      waiting.add(ask);
      if (waiting.size === 1) watch();
      try {
        const asked = begin();
        transaction = asked.transaction;
        asked.work.then((answer) => {
          done();
          resolve(answer);
        }, refused);
      } catch (error) {
        refused(error);
      }
    });

  return { db, answered };
}
