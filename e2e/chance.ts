// Chance that is the same for each seed, for a run of a screen's events in an order nobody wrote.

/** Draws one of `choices` at a time, in the same order for the same seed. */
export function byChance(seed: number): <T>(choices: readonly [T, ...T[]]) => T {
  let at = seed * 7919;
  return (choices) => {
    at = (at * 48271) % 2147483647;
    return choices[at % choices.length] ?? choices[0];
  };
}
