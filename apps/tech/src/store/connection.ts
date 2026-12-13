// One connection to the phone's store, and what is still waiting on it. A store answers in the order it was asked, so
// how long the oldest ask has waited says whether the connection still answers. Once it does not, everything on it is
// given up together and in that order: asked again on a fresh one, an older write never lands over a newer.

/** The phone's store did not answer in its time. */
export class StoreSilent extends Error {
  constructor() {
    super("the phone’s storage did not answer");
    this.name = "StoreSilent";
  }
}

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

/** One ask still waiting: how long it has once it is the oldest, and what ends it unanswered. */
interface Waiting {
  readonly patience: number;
  readonly end: () => void;
}

export interface Connection {
  readonly db: IDBDatabase;
  /** What a transaction answers, or StoreSilent once the connection is given up. */
  readonly answered: <T>(work: Promise<T>, patience: number, transaction: IDBTransaction) => Promise<T>;
  /** Lets go of the connection and of everything waiting on it, so none of that can land late. */
  readonly giveUp: () => void;
}

export function connectionTo(db: IDBDatabase): Connection {
  const waiting = new Set<Waiting>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const giveUp = () => {
    clearTimeout(timer);
    const left = [...waiting];
    waiting.clear();
    for (const each of left) each.end();
    db.close();
  };

  /** The oldest ask's time, from when those before it were answered: a photograph being written holds up the next. */
  const watch = () => {
    clearTimeout(timer);
    const [oldest] = waiting;
    if (oldest !== undefined) timer = setTimeout(giveUp, oldest.patience);
  };

  const answered = <T>(work: Promise<T>, patience: number, transaction: IDBTransaction): Promise<T> =>
    new Promise((resolve, reject) => {
      const ask: Waiting = {
        patience,
        end: () => {
          reject(new StoreSilent());
          try {
            transaction.abort();
          } catch {
            // It had ended already.
          }
        },
      };
      const done = () => {
        const [oldest] = waiting;
        if (waiting.delete(ask) && oldest === ask) watch();
      };
      waiting.add(ask);
      if (waiting.size === 1) watch();
      work.then(resolve, reject).finally(done);
    });

  return { db, answered, giveUp };
}
