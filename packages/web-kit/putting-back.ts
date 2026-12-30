// How an app's client (./api.ts, its `turns`) sends what an Undo puts back (docs/decisions/0474-one-undo-at-a-time.md).
// Apart from the client: only an app that offers an Undo loads it.

/** Each keyed write not yet answered, by what it sent: its key, and whether it may have been done (`isLost`). */
export type Keys = Map<string, { readonly key: string; readonly isLost: boolean }>;

/** What the client asks of it for each write. */
export interface Turns {
  /** Sends a write in its turn: once the one that puts a value back is answered, or a record read before it would go over it. */
  inTurn<A>(send: () => Promise<A>): Promise<A>;
  /** The keys of lost writes as this one may use them: the client's, or none for what puts a value back. */
  keysFor(unanswered: Keys, sent: string | null): Keys;
}

/** One for each client. */
export function puttingBack() {
  let isSending = false;
  let isFresh = false;
  let out: Promise<unknown> | null = null;
  const inTurn = <A>(send: () => Promise<A>): Promise<A> => {
    if (!isSending) return out === null ? send() : out.then(() => inTurn(send));
    const sent = send();
    // One Undo may send several at once: what comes later waits for them all.
    const ended: Promise<unknown> = Promise.allSettled([out, sent]).finally(() => {
      if (out === ended) out = null;
    });
    out = ended;
    return sent;
  };
  return {
    inTurn,
    // Its own key is not kept either: a later save of the same value would be answered from it, and nothing written.
    keysFor: (unanswered: Keys, sent: string | null): Keys => {
      if (sent !== null && (isSending || isFresh)) unanswered.delete(sent);
      const none: Keys = new Map();
      return isSending ? none : unanswered;
    },
    /**
     * Does what saves a value, its write under a new key: one sent before word for word, whose answer never came, would
     * else be answered for again though another value has been saved since. Its own key is kept, for the same sent again.
     * Only what it sends before it waits for anything, and never what adds a thing, which would be added twice.
     */
    fresh: <T>(work: () => Promise<T>): Promise<T> => {
      isFresh = true;
      try {
        return work();
      } finally {
        isFresh = false;
      }
    },
    /**
     * Does what puts a value back, its write under a new key: one sent before word for word, whose answer never came,
     * would else be answered for again, and nothing written. Only what it sends before it waits for anything is its own:
     * whatever else goes while it is out keeps its key, or a lost one sent again would be done twice.
     */
    anew: <T>(work: () => Promise<T>): Promise<T> => {
      isSending = true;
      try {
        return work();
      } finally {
        isSending = false;
      }
    },
  } satisfies Turns & { anew: unknown; fresh: unknown };
}
