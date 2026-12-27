// A second tap (packages/ui/second-tap.ts) in any order: seeded sequences of presses by a finger, a mouse and the keys, on
// one spot, beside it and far off, held while something changes, of rows that go, panels that open and close, buttons that
// change their words, their step or are sent, each held against the rule written out below as a person would tell it: by
// what was drawn where, frame by frame, and never by how the page was changed.

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { refuseSecondTaps } from "../../packages/ui/second-tap.ts";
import { down, layOut, lift, press, says, tap, wait, startAfresh } from "./spots.ts";

const SEEDS = 60;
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
  isSent: boolean;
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
const isWas = (was: Drawn | undefined, each: Drawn, y: number) =>
  was !== undefined && isSameThing(was, each) && (isOn(was, y) || y === was.top + TALL);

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
      const isPressed = each.id === last.on?.id;
      if (was === undefined || !isSameThing(was, each) || was.top !== each.top || (isPressed && was.step !== each.step))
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
    if (what !== "sent" || last?.on === null || last === null) return;
    const button = buttons.get(last.on.id);
    if (button?.isConnected !== true) return;
    button.setAttribute("aria-busy", "true");
    await wait(20);
    button.removeAttribute("aria-busy");
    last.isSent = true;
    last.since.set(last.on.id, performance.now());
    await wait(17);
  };

  /** Whether one there is newer than the last press and has not been left alone for half a second since. */
  const isNew = (each: Drawn, y: number, now: number): boolean => {
    if (last === null) return false;
    if (each.id === last.on?.id) {
      if (!last.isSent && isSameThing(each, last.on) && each.step === last.on.step) return false;
    } else if (isWas(last.then.get(each.id), each, y)) return false;
    return now - (last.since.get(each.id) ?? -Infinity) < HALF;
  };
  /** The rule for a press at `y`: what it is on, where it counts. */
  const rule = (y: number, reach: number): Drawn | null => {
    const now = performance.now();
    const on = drawn.find((each) => isOn(each, y)) ?? null;
    const before = last !== null && Math.abs(y - last.y) <= last.reach ? last : null;
    const isRefused = before !== null && on !== null && isNew(on, y, now);
    const recent = new Set<number>();
    for (const [id, since] of before?.since ?? []) {
      if (now - since >= HALF) continue;
      before?.since.set(id, now);
      recent.add(id);
    }
    if (isRefused) return null;
    const then = new Map<number, Drawn>();
    const since = new Map<number, number>();
    for (const each of drawn) {
      const was = recent.has(each.id) && each !== on ? before?.then.get(each.id) : each;
      if (was !== undefined) then.set(each.id, was);
      if (recent.has(each.id) && each !== on) since.set(each.id, now);
    }
    last = { y, reach, on, isSent: false, then, since };
    return on;
  };

  // The run before is forgotten, as by any key.
  await press("Escape");
  await render();
  for (let step = 0; step < STEPS; step += 1) {
    heard.length = 0;
    const what = oneOf(["tap", "tap", "tap", "tap", "held", "mouse", "reader", "scroll", "change", "wait"] as const);
    // Never where a part's edge is, so that which one is under the finger is no matter of a pixel.
    const y = oneOf([110, 122, 122, 122, 134, 150, 166, 210]);
    let expected: number[] = [];
    if (what === "tap" || what === "mouse") {
      const by = what === "mouse" ? "mouse" : "touch";
      const on = rule(y, by === "mouse" ? 10 : 40);
      await tap(200, y, by);
      expected = on === null || isPanel(on) ? [] : [on.id];
      if (on === null) counts.refused += 1;
      else counts.taken += 1;
    } else if (what === "held") {
      const on = rule(y, 40);
      const before = on === null ? null : { ...on };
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

it("agrees with the rule in every order", async () => {
  const all = { refused: 0, taken: 0 };
  for (let seed = 0; seed < SEEDS; seed += 1) {
    const { refused, taken } = await run(seed);
    all.refused += refused;
    all.taken += taken;
  }
  // A run in which nothing is refused, or everything, would prove nothing.
  expect(all.refused).toBeGreaterThan(300);
  expect(all.taken).toBeGreaterThan(300);
}, 60_000);
