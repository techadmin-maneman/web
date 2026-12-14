// The brand's drawings as everything here draws them, made from the owner's kit (design/brand/kit, as it was given):
// the mark and the wordmark each as one outline in a box that fits it, and the logo two ways, the mark above the
// wordmark as the kit has it, and beside it for a header, which the kit leaves to us. No shape is changed: each is
// the kit's own outline, its points moved to a box a thousand wide and rounded to a whole unit, half a pixel of one
// drawn 1,000 px wide at most.
//
//   node scripts/build/make-brand.ts
//
// Writes design/brand/*.svg and packages/brand/marks.ts. The referral card is made from them in turn
// (./make-house-card.ts).

import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { format } from "prettier";
import { colourOf } from "../../packages/brand/colours.ts";
import { TAB_MARK } from "../../packages/brand/images.ts";

const BRAND = "design/brand";
const WIDTH = 1000;

/** The kit is traced: each file draws its shapes in one group, moved and turned over by this. */
const TRACED = { transform: "translate(0.000000,3762.000000) scale(0.100000,-0.100000)", down: 3762, scale: 0.1 };

type Point = readonly [number, number];
/** A shape's outline: where each line or curve of it goes, in the kit's own points. */
type Step = { readonly kind: "M" | "l" | "c"; readonly to: readonly Point[] } | { readonly kind: "z" };

/** The points each of a traced path's commands takes. */
const POINTS: Readonly<Record<string, number>> = { m: 1, l: 1, c: 3 };

/** A traced path's steps, from its relative commands; one it has that the kit never used is refused. */
function* stepsOf(path: string): Generator<Step> {
  const tokens = path.match(/[A-Za-z]|-?\d+(?:\.\d+)?/g) ?? [];
  let at: Point = [0, 0];
  let start: Point = [0, 0];
  let command = "";
  for (let index = 0; index < tokens.length;) {
    if (/[A-Za-z]/.test(tokens[index] ?? "")) command = tokens[index++] ?? "";
    if (command === "z") {
      at = start;
      yield { kind: "z" };
      continue;
    }
    const kind = command.toLowerCase();
    const count = POINTS[kind];
    if (count === undefined || (kind !== "m" && command !== kind)) throw new Error(`the kit's path has a "${command}"`);
    const from = command === "M" ? ([0, 0] as const) : at;
    const to = Array.from({ length: count }, (_, nth): Point => {
      const [x, y] = [Number(tokens[index + nth * 2]), Number(tokens[index + nth * 2 + 1])];
      return [from[0] + x, from[1] + y];
    });
    index += count * 2;
    at = to.at(-1) ?? at;
    if (kind === "m") {
      start = at;
      command = command === "M" ? "L" : "l";
      if (command === "L" && /\d/.test(tokens[index] ?? ""))
        throw new Error("the kit's path has a line with no command");
      yield { kind: "M", to };
    } else yield { kind: kind === "l" ? "l" : "c", to };
  }
}

/** A cubic's least and greatest along one axis, its ends and where it turns. */
function reach(a: number, b: number, c: number, d: number): number[] {
  const [p, q, r] = [-a + 3 * b - 3 * c + d, 2 * (a - 2 * b + c), b - a];
  const turns = Math.abs(p) < 1e-9 ? [-r / q] : [1, -1].map((s) => (-q + s * Math.sqrt(q * q - 4 * p * r)) / (2 * p));
  const value = (t: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  return [a, d, ...turns.filter((t) => t > 0 && t < 1).map(value)];
}

/** The box the steps' ink fills, as left, top, right and bottom in the kit's points. */
function boxOf(steps: readonly Step[]): { left: number; right: number; low: number; high: number } {
  const [xs, ys]: [number[], number[]] = [[], []];
  let at: Point = [0, 0];
  for (const step of steps) {
    if (step.kind === "z") continue;
    const [one, two, end] = step.to;
    if (step.kind === "c" && one !== undefined && two !== undefined && end !== undefined) {
      xs.push(...reach(at[0], one[0], two[0], end[0]));
      ys.push(...reach(at[1], one[1], two[1], end[1]));
    }
    at = step.to.at(-1) ?? at;
    xs.push(at[0]);
    ys.push(at[1]);
  }
  return { left: Math.min(...xs), right: Math.max(...xs), low: Math.min(...ys), high: Math.max(...ys) };
}

interface Drawn {
  readonly d: string;
  readonly height: number;
}

/** A number after another: its sign is enough to part them. */
const parted = (value: number, first: boolean): string => `${first || value < 0 ? "" : " "}${String(value)}`;

/** The steps as one path in a box WIDTH wide, whole units throughout, each move measured from the point as written. */
function draw(steps: readonly Step[]): Drawn {
  const box = boxOf(steps);
  const unit = WIDTH / (box.right - box.left);
  const place = ([x, y]: Point): Point => [Math.round((x - box.left) * unit), Math.round((box.high - y) * unit)];
  let [at, start]: [Point, Point] = [
    [0, 0],
    [0, 0],
  ];
  let d = "";
  let last = "";
  for (const step of steps) {
    if (step.kind === "z") {
      d += "z";
      at = start;
    } else {
      const points = step.to.map(place);
      const from = step.kind === "M" ? ([0, 0] as const) : at;
      const values = points.flatMap(([x, y]) => [x - from[0], y - from[1]]);
      const named = step.kind !== last;
      d += (named ? step.kind : "") + values.map((value, nth) => parted(value, named && nth === 0)).join("");
      at = points.at(-1) ?? at;
      if (step.kind === "M") start = at;
    }
    last = step.kind;
  }
  return { d, height: Math.ceil((box.high - box.low) * unit) };
}

function fromKit(file: string): Drawn {
  const svg = readFileSync(`${BRAND}/kit/${file}`, "utf8");
  if (!svg.includes(`transform="${TRACED.transform}"`)) throw new Error(`${file} is not drawn as the kit was`);
  return draw([...svg.matchAll(/<path d="([^"]+)"/g)].flatMap((match) => [...stepsOf(match[1] ?? "")]));
}

const mark = fromKit("ManeMan_mark_navy.svg");
const wordmark = fromKit("ManeMan_wordmark_navy.svg");

/** Where each part of a logo stands: how wide it is drawn, from where. */
interface Part {
  readonly drawn: Drawn;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

/** The mark above the wordmark, as the kit's own logo measures. */
const STACKED = { width: WIDTH, height: 724.5 };
const stacked: readonly Part[] = [
  { drawn: mark, x: 184.3, y: 0, width: 622 },
  { drawn: wordmark, x: 0, y: 592.5, width: WIDTH },
];

/**
 * The mark beside the wordmark, as a header has them, the mark 100 tall (LOCKUP, which the site and the apps draw by):
 * the wordmark a third of its height, set a third of its width apart, each on the other's middle.
 */
const WORD = 36;
const markWidth = (100 * WIDTH) / mark.height;
const wordWidth = (WORD * WIDTH) / wordmark.height;
const gap = markWidth / 3;
const beside: readonly Part[] = [
  { drawn: mark, x: 0, y: 0, width: markWidth },
  { drawn: wordmark, x: markWidth + gap, y: (100 - WORD) / 2, width: wordWidth },
];

const at = (value: number) => String(Number(value.toFixed(2)));
const svgOf = (size: { width: number; height: number }, parts: readonly Part[], fills: readonly string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${at(size.width)} ${at(size.height)}" width="${at(size.width)}" height="${at(size.height)}" role="img" aria-label="Mane Man">
${parts
  .map(({ drawn, x, y, width }, nth) => {
    const place =
      x === 0 && y === 0 && width === WIDTH
        ? ""
        : ` transform="translate(${at(x)} ${at(y)}) scale(${String(Number((width / WIDTH).toFixed(5)))})"`;
    return `  <path fill="${fills[nth] ?? fills[0] ?? ""}" fill-rule="evenodd"${place} d="${drawn.d}"/>`;
  })
  .join("\n")}
</svg>
`;

const tokens = readFileSync("packages/brand/tokens.css", "utf8");
const [navy, gilt] = [colourOf("--ink", tokens), colourOf("--gilt", tokens)].map((colour) => colour.toUpperCase());
/** The kit's white, which is the site's paper-white and not #FFFFFF. */
const white = /fill="(#[0-9A-F]{6})"/.exec(readFileSync(`${BRAND}/kit/ManeMan_wordmark_white.svg`, "utf8"))?.[1] ?? "";

const files: Record<string, string> = {};
const alone = (name: string, drawn: Drawn, fills: Readonly<Record<string, string>>) => {
  for (const [colour, fill] of Object.entries(fills)) {
    const part = { drawn, x: 0, y: 0, width: WIDTH };
    files[`${name}-${colour}.svg`] = svgOf({ width: WIDTH, height: drawn.height }, [part], [fill]);
  }
};
alone("mark", mark, { navy: navy ?? "", gilt: gilt ?? "", white, black: "#000000" });
alone("wordmark", wordmark, { navy: navy ?? "", gilt: gilt ?? "", white });
const both = { navy: [navy ?? ""], gilt: [gilt ?? "", white], white: [white] };
for (const [colour, fills] of Object.entries(both)) {
  files[`logo-${colour}.svg`] = svgOf(STACKED, stacked, fills);
  files[`lockup-${colour}.svg`] = svgOf({ width: markWidth + gap + wordWidth, height: 100 }, beside, fills);
}
/**
 * The browser tab's icon: the kit's two, gilt on navy in a dark browser and navy on white in a light one, the mark larger
 * in it than the kit's, as a tab draws it at 16 px.
 */
const tab = {
  drawn: mark,
  x: (100 - 100 * TAB_MARK) / 2,
  y: 50 - (TAB_MARK * mark.height) / 20,
  width: 100 * TAB_MARK,
};
files["icon.svg"] = svgOf({ width: 100, height: 100 }, [tab], [gilt ?? ""]).replace(
  ">\n",
  `>\n  <style>@media (prefers-color-scheme:light){.ground{fill:${white}}.ground+path{fill:${navy ?? ""}}}</style>\n  <path class="ground" fill="${navy ?? ""}" d="M0 0h100v100H0z"/>\n`,
);
for (const old of readdirSync(BRAND)) if (old.endsWith(".svg")) rmSync(`${BRAND}/${old}`);
for (const [name, svg] of Object.entries(files)) writeFileSync(`${BRAND}/${name}`, svg);

const shape = (drawn: Drawn) => `{ viewBox: "0 0 ${String(WIDTH)} ${String(drawn.height)}", d: "${drawn.d}" }`;
const module = `// Written by scripts/build/make-brand.ts from the owner's kit (design/brand/kit): the brand's drawings as path data. Never
// edited by hand.

export interface Drawing {
  readonly viewBox: string;
  readonly d: string;
}

/** The mark, the crown. */
export const MARK: Drawing = ${shape(mark)};

/** The wordmark, the name. */
export const WORDMARK: Drawing = ${shape(wordmark)};

/** The mark beside the wordmark, by the mark's height: the wordmark's height, and what parts them. */
export const LOCKUP = { word: ${String(WORD / 100)}, gap: ${at(gap / 100)} } as const;
`;
writeFileSync("packages/brand/marks.ts", await format(module, { parser: "typescript", printWidth: 120 }));
console.log(
  `mark ${String(WIDTH)} x ${String(mark.height)}, wordmark ${String(WIDTH)} x ${String(wordmark.height)}, ${String(Object.keys(files).length)} files`,
);
