// The technician app's Hindi (apps/tech/src/lang/hindi.ts) as its build writes it: what is looked for in one column and
// its Hindi in another, made what the files hold again as the app starts. Like beside like, they compress to 2 KB less
// of what a phone keeps (docs/decisions/0284-the-first-screen-and-the-precache.md). Both files' lines are one table, in
// the Hindi's order, which the app's own file carries and the catalog's does not: where both word a line, the app's wins,
// as it does in hindi.ts. Patterns keep their order, as the first to match is the one used.

import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const FILES = ["catalog-hi", "app-hi"] as const;
type File = (typeof FILES)[number];
const MARK = "\0mm-hindi:";

export interface Hindi {
  readonly strings: Readonly<Record<string, string>>;
  readonly patterns: readonly { readonly match: string; readonly hi: string }[];
}

/** Pairs as two columns, read back as a list of pairs. */
function columns(pairs: readonly (readonly [string, string])[]): string {
  if (pairs.flat().some((line) => line.includes("\n"))) throw new Error("a line of Hindi holds a line break");
  const [found, hindi] = ([0, 1] as const).map((at) => JSON.stringify(pairs.map((pair) => pair[at]).join("\n")));
  return `pairs(${String(hindi)}, ${String(found)})`;
}

/** The module that stands for one of the two files, given both. */
export function written(file: File, both: Readonly<Record<File, Hindi>>): string {
  const { strings: _, patterns, ...rest } = both[file];
  const lines = Object.entries(file === "app-hi" ? { ...both["catalog-hi"].strings, ...both["app-hi"].strings } : {});
  lines.sort(([, one], [, other]) => (one < other ? -1 : 1));
  return `const pairs = (hindi, found) => {
  const lines = hindi.split("\\n");
  return found.split("\\n").map((line, at) => [line, lines[at]]);
};
export default {
  ...${JSON.stringify(rest)},
  strings: ${lines.length === 0 ? "{}" : `Object.fromEntries(${columns(lines)})`},
  patterns: ${columns(patterns.map(({ match, hi }) => [match, hi]))}.map(([match, hi]) => ({ match, hi })),
};`;
}

export const hindiColumns: Plugin = {
  name: "mm-hindi-columns",
  apply: "build",
  enforce: "pre",
  resolveId: (id) => {
    const file = FILES.find((each) => id === `./${each}.json`);
    return file === undefined ? null : MARK + file;
  },
  load: (id) => {
    const file = FILES.find((each) => id === MARK + each);
    if (file === undefined) return null;
    const read = (each: File) => JSON.parse(readFileSync(`apps/tech/src/lang/${each}.json`, "utf8")) as Hindi;
    return written(file, { "catalog-hi": read("catalog-hi"), "app-hi": read("app-hi") });
  },
};
