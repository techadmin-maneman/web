// Chance for a seeded run, the same for a seed each time, so a run that fails is told by its seed.

/** Numbers from 0 to 1 (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Takes one of those given, by chance. */
export function seeded(seed: number): <Each>(of: readonly [Each, ...Each[]]) => Each {
  const next = numbers(seed);
  return (of) => of[Math.floor(next() * of.length)] ?? of[0];
}
