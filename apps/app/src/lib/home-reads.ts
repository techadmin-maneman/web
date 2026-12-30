// Which answer to a read of Home is drawn (App.tsx). An answer can come late, or be the copy the phone kept
// (apps/app/sw/sw.ts), so each is judged by when it was asked for, never by when it came: none is drawn over one asked
// for later, nor over what a press since has changed. Times are the phone's clock, which the service worker keeps on
// its copy too.

export interface HomeReads {
  /** A read about to be asked for: its time, later than any before it here. */
  readonly ask: () => number;
  /** A press was answered, and Home is read again at `asked`: nothing asked for before it is drawn from now on. */
  readonly pressed: (asked: number) => void;
  /** The first Home of a session, drawn whatever its age: there is nothing else to show. */
  readonly first: (askedFor: number) => void;
  /** Whether a Home asked for then is drawn, over the one drawn now. */
  readonly draws: (askedFor: number) => boolean;
  /** Whether a read asked for then was asked for after the Home drawn. */
  readonly isSince: (asked: number) => boolean;
  /** A choice Home must not contradict is on its way: no Home is drawn until what this gives back is called. */
  readonly hold: () => () => void;
}

export function homeReads(): HomeReads {
  let last = 0;
  let bar = 0;
  let held = 0;
  /** When the Home drawn was asked for; null until there is one. */
  let drawn: number | null = null;
  return {
    ask: () => {
      last = Math.max(Date.now(), last + 1);
      return last;
    },
    pressed: (asked) => {
      bar = asked;
    },
    first: (askedFor) => {
      drawn = askedFor;
    },
    draws: (askedFor) => {
      if (drawn === null || held > 0 || askedFor < Math.max(bar, drawn)) return false;
      drawn = askedFor;
      return true;
    },
    isSince: (asked) => drawn !== null && asked > drawn,
    hold: () => {
      held += 1;
      return () => {
        held -= 1;
      };
    },
  };
}
