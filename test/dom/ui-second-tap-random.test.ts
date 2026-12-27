// A second tap (packages/ui/second-tap.ts) in any order: seeded sequences of presses by a finger, a mouse and the keys, on
// one spot, beside it and far off, held while something changes, of rows that go, panels that open and close, buttons that
// change their words, their step or are sent, each held against the rule written out below as a person would tell it: by
// what was drawn where, frame by frame, and never by how the page was changed.

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { refuseSecondTaps } from "../../packages/ui/second-tap.ts";
import { down, layOut, lift, press, says, tap, wait, startAfresh } from "./spots.ts";

/** Tests, and how many seeds each. */
const RUNS = 8;
const SEEDS = 4;
const STEPS = 100;
const HALF = 500;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed + 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A button of the page as a person tells it: which it is, what it says and under which heading, and where it stands. */
interface Drawn {
  readonly id: number;
  readonly says: string;
  readonly step: string;
  readonly top: number;
}
interface World {
  readonly step: string;
  readonly rows: readonly { readonly id: number; readonly says: string }[];
  readonly panel: { readonly id: number; readonly says: string } | null;
}

/** Three rows of 44 px one under another; a panel's one button stands over the first, and the panel over all the page. */
const TOP = 100;
const TALL = 44;
const drawnOf = ({ step, rows, panel }: World): readonly Drawn[] =>
  panel === null
    ? rows.map((row, nth) => ({ ...row, step, top: TOP + nth * TALL }))
    : [
        { ...panel, step: "", top: TOP },
        // A press on it beside its button may close it, so it is a thing to press as well.
        { id: -panel.id, says: "", step: "", top: 0 },
      ];
const isPanel = ({ id }: Drawn) => id < 0;
const isOn = (each: Drawn, y: number) => isPanel(each) || (y >= each.top && y < each.top + TALL);

/** The rule's own memory: the last press, what was drawn as it was made, and since when each has been drawn as it is. */
interface Last {
  readonly y: number;
  readonly reach: number;
  readonly on: Drawn | null;
  /** Each pressed in this burst, and whether it has been sent since: told from itself by its step too. */
  readonly pressed: ReadonlyMap<number, { isSent: boolean }>;
  /** Where each stood then, or, of one new by then, where it had stood before it changed. */
  readonly then: ReadonlyMap<number, Drawn>;
  readonly since: Map<number, number>;
}

beforeAll(refuseSecondTaps);
beforeEach(() => {
  vi.useFakeTimers();
  layOut();
});
afterEach(async () => {
  await startAfresh();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const isSameThing = (one: Drawn, other: Drawn) => one.id === other.id && one.says === other.says;
/** Whether a part of it is within reach of the last press: farther off, the rule knows nothing of it. */
const isNear = (each: Drawn, { y, reach }: Pick<Last, "y" | "reach">) =>
  isPanel(each) || (each.top <= y + reach && each.top + TALL > y - reach);

async function run(seed: number): Promise<{ readonly refused: number; readonly taken: number }> {
  const next = numbers(seed);
  const oneOf = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)] as T;
  let nth = 0;
  const row = () => ({ id: (nth += 1), says: "Release" });
  let world: World = { step: "Wash", rows: [row(), row(), row()], panel: null };
  let drawn = drawnOf(world);
  let last: Last | null = null;
  const done: string[] = [];
  const heard: number[] = [];
  const counts = { refused: 0, taken: 0 };

  document.body.innerHTML = "<main><h2></h2><div></div></main><section></section>";
  const main = document.querySelector("main div");
  const over = document.querySelector("section");
  const buttons = new Map<number, HTMLButtonElement>();
  /** Each button is one element for as long as it is there, as React keeps it. */
  const buttonOf = ({ id, says: words, top }: Drawn) => {
    const button = buttons.get(id) ?? document.createElement("button");
    if (!buttons.has(id)) button.addEventListener("click", () => heard.push(id));
    buttons.set(id, button);
    if (button.textContent !== words) button.textContent = words;
    button.dataset.at = `20 ${String(top)} 300 ${String(TALL)}`;
    return button;
  };
  const render = async () => {
    const heading = document.querySelector("h2");
    if (heading !== null && heading.textContent !== world.step) heading.textContent = world.step;
    const rows = world.rows.map((each, at) => buttonOf({ ...each, step: "", top: TOP + at * TALL }));
    for (const child of [...(main?.children ?? [])]) if (!rows.some((each) => each === child)) child.remove();
    rows.forEach((each, at) => {
      if (main?.children[at] !== each) main?.insertBefore(each, main.children[at] ?? null);
    });
    const { panel } = world;
    if (panel === null) over?.replaceChildren();
    else if (over?.querySelector("dialog") === null) {
      const dialog = document.createElement("dialog");
      dialog.setAttribute("open", "");
      over.append(dialog);
    }
    if (panel !== null) over?.querySelector("dialog")?.replaceChildren(buttonOf({ ...panel, step: "", top: TOP }));
    // Heard of by the browser's own word, and drawn in the next frame.
    await says(document.body, new Event("drawn"));
    await wait(17);
    const now = performance.now();
    const before = drawn;
    drawn = drawnOf(world);
    if (last === null) return;
    for (const each of drawn) {
      const was = before.find(({ id }) => id === each.id);
      const isPressed = last.pressed.has(each.id);
      if (!isNear(each, last)) last.since.delete(each.id);
      else if (
        was === undefined ||
        !isSameThing(was, each) ||
        was.top !== each.top ||
        (isPressed && was.step !== each.step)
      )
        last.since.set(each.id, now);
    }
  };

  const change = async (what = oneOf(["row", "open", "close", "words", "step", "sent"] as const)) => {
    const { rows, panel } = world;
    if (what === "row") world = { ...world, rows: [...rows.slice(1), row()] };
    if (what === "open" && panel === null) world = { ...world, panel: { id: (nth += 1), says: "Yes" } };
    if (what === "close") world = { ...world, panel: null };
    if (what === "words")
      world = { ...world, rows: rows.map((each, at) => (at === 0 ? { ...each, says: `${each.says}!` } : each)) };
    if (what === "step") world = { ...world, step: `${world.step}!` };
    done.push(what);
    await render();
    if (what !== "sent" || last === null) return;
    const drawnOnes = [...last.pressed].filter(([id]) => drawn.some((each) => each.id === id));
    if (drawnOnes.length === 0) return;
    const [id, sending] = oneOf(drawnOnes);
    buttons.get(id)?.setAttribute("aria-busy", "true");
    await wait(20);
    buttons.get(id)?.removeAttribute("aria-busy");
    sending.isSent = true;
    last.since.set(id, performance.now());
    await wait(17);
  };

  /** Whether one there is newer than the last press and has not been left alone for half a second since. */
  const isNew = (each: Drawn, before: Last, y: number, now: number): boolean => {
    if (now - (before.since.get(each.id) ?? -Infinity) >= HALF) return false;
    const was = before.then.get(each.id);
    const pressed = before.pressed.get(each.id);
    if (was === undefined || !isSameThing(was, each) || pressed?.isSent === true) return true;
    if (pressed !== undefined && was.step !== each.step) return true;
    return each.id !== before.on?.id && !isOn(was, y) && y !== was.top + TALL;
  };
  /** The rule for a press at `y`: what it is on, null on bare ground, and whether it is refused. */
  const rule = (y: number, reach: number): { readonly on: Drawn | null; readonly isRefused: boolean } => {
    const now = performance.now();
    const on = drawn.find((each) => isOn(each, y)) ?? null;
    const before = last !== null && Math.abs(y - last.y) <= last.reach ? last : null;
    const isRefused = before !== null && on !== null && isNew(on, before, y, now);
    const recent = new Set([...(before?.since ?? [])].filter(([, since]) => now - since < HALF).map(([id]) => id));
    for (const id of recent) before?.since.set(id, now);
    if (isRefused) return { on, isRefused };
    const pressed = new Map<number, { isSent: boolean }>();
    for (const [id, { isSent }] of before?.pressed ?? []) pressed.set(id, { isSent: isSent && recent.has(id) });
    if (on !== null) pressed.set(on.id, { isSent: false });
    const then = new Map<number, Drawn>();
    const since = new Map<number, number>();
    for (const each of drawn) {
      if (!isNear(each, { y, reach })) continue;
      const isStillNew = recent.has(each.id) && each !== on;
      const was = isStillNew ? before?.then.get(each.id) : each;
      if (was !== undefined) then.set(each.id, was);
      if (isStillNew) since.set(each.id, now);
    }
    last = { y, reach, on, pressed, then, since };
    return { on, isRefused };
  };

  // The run before is forgotten, as by any key.
  await press("Escape");
  await render();
  for (let step = 0; step < STEPS; step += 1) {
    heard.length = 0;
    const what = oneOf(["tap", "tap", "tap", "tap", "held", "mouse", "reader", "scroll", "change", "wait"] as const);
    // Never where a part's edge is, so that which one is under the finger is no matter of a pixel.
    // At 92 there is bare ground, just over the first row.
    const y = oneOf([92, 92, 110, 122, 122, 122, 134, 150, 166, 210]);
    let expected: number[] = [];
    if (what === "tap" || what === "mouse") {
      const by = what === "mouse" ? "mouse" : "touch";
      const { on, isRefused } = rule(y, by === "mouse" ? 10 : 40);
      await tap(200, y, by);
      expected = isRefused || on === null || isPanel(on) ? [] : [on.id];
      if (isRefused) counts.refused += 1;
      else counts.taken += 1;
    } else if (what === "held") {
      const { on, isRefused } = rule(y, 40);
      const before = on === null || isRefused ? null : { ...on };
      await down(200, y);
      await change();
      await lift(200, y);
      const under = drawn.find((each) => isOn(each, y));
      if (
        before !== null &&
        !isPanel(before) &&
        under !== undefined &&
        isSameThing(before, under) &&
        before.step === under.step
      )
        expected = [before.id];
    } else if (what === "reader") {
      const on = oneOf(drawn.filter((each) => !isPanel(each)));
      buttons.get(on.id)?.click();
      expected = [on.id];
    } else if (what === "scroll") {
      last = null;
      if (next() < 0.5) await press("Escape");
      else await says(document.body, new PointerEvent("pointercancel", { bubbles: true }));
    } else if (what === "change") await change();
    done.push(`${what} ${String(y)}`);
    expect(heard, `seed ${String(seed)}: ${done.slice(-9).join(", ")}`).toEqual(expected);
    if (expected.length > 0 && next() < 0.6) await change();
    await wait(oneOf([0, 40, 130, 280, 460, 700]));
  }
  return counts;
}

// Several short ones, side by side in the report: a build machine takes six times as long over each as a desk does.
it.each(Array.from({ length: RUNS }, (_, at) => at))(
  "agrees with the rule in every order: %i",
  async (nth) => {
    const all = { refused: 0, taken: 0 };
    for (let seed = nth * SEEDS; seed < (nth + 1) * SEEDS; seed += 1) {
      const { refused, taken } = await run(seed);
      all.refused += refused;
      all.taken += taken;
    }
    // A run in which nothing is refused, or everything, would prove nothing.
    expect(Math.min(all.refused, all.taken)).toBeGreaterThan(8);
  },
  60_000,
);
