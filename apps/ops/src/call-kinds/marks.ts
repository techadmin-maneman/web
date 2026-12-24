// A text against the one before it, word by word: what stayed, what is new and what went, for a kind's page and its
// approval to mark. A word or two in common inside a rewritten line is marked with it, so a line reads as one change.

export interface Mark {
  readonly how: "same" | "new" | "gone";
  readonly words: string;
}

/** The fewest pieces in common, spaces counted, worth breaking a rewritten line for: five words with their spaces. */
const WORTH_KEEPING = 11;

const piecesOf = (text: string): string[] => text.match(/\s+|\S+/g) ?? [];

/** For each place in both, how many pieces they have in common from there on. */
function commonFrom(before: readonly string[], now: readonly string[]): Uint16Array[] {
  const rows = Array.from({ length: before.length + 1 }, () => new Uint16Array(now.length + 1));
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      const [row, next] = [rows[i], rows[i + 1]];
      if (row === undefined || next === undefined) continue;
      row[j] = before[i] === now[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  return rows;
}

/** Each run of pieces that stayed, or that changed together, in order. */
interface Run {
  same: string[];
  gone: string[];
  fresh: string[];
}
function runsOf(before: readonly string[], now: readonly string[]): Run[] {
  const common = commonFrom(before, now);
  const runs: Run[] = [];
  const last = (isSame: boolean): Run => {
    const held = runs.at(-1);
    if (held !== undefined && held.same.length > 0 === isSame) return held;
    const next = { same: [], gone: [], fresh: [] };
    runs.push(next);
    return next;
  };
  let [i, j] = [0, 0];
  while (i < before.length || j < now.length) {
    const [old, fresh] = [before[i], now[j]];
    if (old !== undefined && old === fresh) {
      last(true).same.push(old);
      i += 1;
      j += 1;
    } else if (fresh === undefined || (old !== undefined && (common[i + 1]?.[j] ?? 0) >= (common[i]?.[j + 1] ?? 0))) {
      last(false).gone.push(old ?? "");
      i += 1;
    } else {
      last(false).fresh.push(fresh);
      j += 1;
    }
  }
  return runs;
}

/** A run in common too short to break a changed line for, taken into the changes on both sides of it. */
function joined(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const [at, run] of runs.entries()) {
    const held = out.at(-1);
    const isShort =
      run.same.length > 0 && run.same.length < WORTH_KEEPING && !run.same.some((each) => each.includes("\n"));
    const isBetween = held !== undefined && held.same.length === 0 && at < runs.length - 1;
    if (isShort && isBetween) {
      held.gone.push(...run.same);
      held.fresh.push(...run.same);
    } else if (run.same.length === 0 && held?.same.length === 0) {
      held.gone.push(...run.gone);
      held.fresh.push(...run.fresh);
    } else {
      out.push({ same: [...run.same], gone: [...run.gone], fresh: [...run.fresh] });
    }
  }
  return out;
}

/** What stayed, went and is new between two texts, in the order to read them: what went before what took its place. */
export function marksOf(before: string, now: string): Mark[] {
  return joined(runsOf(piecesOf(before), piecesOf(now))).flatMap(({ same, gone, fresh }) =>
    [
      { how: "same" as const, words: same.join("") },
      { how: "gone" as const, words: gone.join("") },
      { how: "new" as const, words: fresh.join("") },
    ].filter(({ words }) => words !== ""),
  );
}
