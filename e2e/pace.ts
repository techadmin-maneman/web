// A person's pace for the tests. Playwright presses the moment a thing has come, which no finger does on the spot of its
// last press: a press there, on what has come since, is that press's second tap, and does nothing for half a second
// (docs/decisions/0469-a-second-tap-is-the-firsts.md). So a locator's click within reach of the last waits that half second,
// as does Enter or Space after another. A forced click, and the mouse's and the keyboard's own presses (`page.mouse`,
// `page.keyboard.down`), wait for nothing, for a test of a second tap, or of quick work.

import type { Keyboard, Locator, Page } from "@playwright/test";

/** Longer than the half second, by a few frames. */
const REST_MS = 560;
/** A little beyond how far from the last press a mouse's, and a finger's, second lands. */
const REACH = { click: 12, tap: 42 } as const;

interface Spot {
  readonly x: number;
  readonly y: number;
}
interface PressOptions {
  readonly position?: Spot;
  readonly trial?: boolean;
  readonly force?: boolean;
  readonly timeout?: number;
}
type Presses = Record<string, (this: Locator, ...given: unknown[]) => Promise<unknown>>;
type Keys = (this: Keyboard, key: string, ...given: unknown[]) => Promise<void>;

const spots = new WeakMap<Page, Spot>();
/** The keyboards whose last key was Enter or Space. */
const struck = new WeakSet<Keyboard>();
const paced = new WeakSet<object>();

const rest = () =>
  new Promise((done) => {
    setTimeout(done, REST_MS);
  });
const strikes = (key: string) => key === "Enter" || key === "Space" || key === " ";

function paceKeys(keyboard: Keyboard): void {
  const proto = Object.getPrototypeOf(keyboard) as { press: Keys };
  if (paced.has(proto)) return;
  paced.add(proto);
  const { press } = proto;
  proto.press = async function (key, ...given) {
    if (strikes(key) && struck.has(this)) await rest();
    if (strikes(key)) struck.add(this);
    else struck.delete(this);
    await press.call(this, key, ...given);
  };
}

/** Where a part is as it is pressed, which scrolls it into view first. One not there says so itself, as it is pressed. */
async function boxOf(part: Locator, waits: { readonly timeout?: number }) {
  const box = await part.boundingBox(waits).catch(() => null);
  const size = part.page().viewportSize();
  if (box === null || size === null || (box.y >= 0 && box.y + box.height <= size.height)) return box;
  await part.scrollIntoViewIfNeeded(waits).catch(() => undefined);
  return part.boundingBox(waits).catch(() => null);
}

/** Whether a tick or a dot is as it is asked to be already: Playwright presses nothing then. */
async function isSetAlready(part: Locator, name: string, wanted: unknown, timeout?: number): Promise<boolean> {
  if (!["check", "uncheck", "setChecked"].includes(name)) return false;
  const isWanted = name === "setChecked" ? wanted === true : name === "check";
  return (await part.isChecked(timeout === undefined ? {} : { timeout }).catch(() => !isWanted)) === isWanted;
}

/** Gives every locator's press in this worker a person's pace. */
export function atAPersonsPace(page: Page): void {
  paceKeys(page.keyboard);
  const proto = Object.getPrototypeOf(page.locator("body")) as Presses;
  if (paced.has(proto)) return;
  paced.add(proto);
  for (const name of ["click", "dblclick", "tap", "check", "uncheck", "setChecked"]) {
    const act = proto[name];
    if (act === undefined) throw new Error(`Playwright's locator has no ${name}`);
    proto[name] = async function (...given) {
      const {
        position,
        trial = false,
        force = false,
        timeout,
      } = ((name === "setChecked" ? given[1] : given[0]) ?? {}) as PressOptions;
      if (trial) return act.apply(this, given);
      const on = this.page();
      const last = spots.get(on);
      if (await isSetAlready(this, name, given[0], timeout)) return act.apply(this, given);
      const box = await boxOf(this, timeout === undefined ? {} : { timeout });
      const spot = box && {
        x: box.x + (position?.x ?? box.width / 2),
        y: box.y + (position?.y ?? box.height / 2),
      };
      const reach = name === "tap" ? REACH.tap : REACH.click;
      // Forced, it is a tap already on its way.
      if (!force && spot && last && Math.hypot(spot.x - last.x, spot.y - last.y) <= reach) await rest();
      if (spot) spots.set(on, spot);
      struck.delete(on.keyboard);
      return act.apply(this, given);
    };
  }
  const { press } = proto;
  if (press === undefined) throw new Error("Playwright's locator has no press");
  proto.press = async function (...given) {
    const { keyboard } = this.page();
    const isStruck = strikes(String(given[0]));
    if (isStruck && struck.has(keyboard)) {
      // The keyboard first: a person has moved it there before the next key, which is not struck as it lands.
      await this.focus((given[1] ?? {}) as PressOptions).catch(() => undefined);
      await rest();
    }
    if (isStruck) struck.add(keyboard);
    else struck.delete(keyboard);
    return press.apply(this, given);
  };
}
