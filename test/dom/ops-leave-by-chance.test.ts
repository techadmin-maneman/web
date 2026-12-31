// Leave recorded on a technician's page (apps/ops/src/technicians/RecordLeave.tsx) by chance, the same for each seed:
// answered, or its answer lost before or after it landed, pressed again, closed and opened, taken back there or by a
// colleague. The API here does a write once a key, as the real one does. Every name and day is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TechnicianSummary } from "../../apps/ops/src/api.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { Leave } from "../../apps/ops/src/technicians/TechnicianLeave.tsx";
import { DATES } from "../../packages/ui/date-words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { chooseDays } from "./pickers.ts";
import { answered } from "./render-hook.ts";

const copy = technicians.leave;
const NAME = "Imran Qureshi";
const PERIODS = [
  { from: "2027-10-12", to: "2027-10-14", typed: { from: "12 Oct 2027", to: "14 Oct 2027" } },
  { from: "2027-10-19", to: "2027-10-20", typed: { from: "19 Oct 2027", to: "20 Oct 2027" } },
] as const;
type Which = 0 | 1;

/** How a press of Record goes: answered; done, and the answer lost; or lost on its way there. */
type Goes = "answered" | "answer lost" | "never arrived";

const uuid = (nth: number) => `89000000-0000-4000-8000-${String(nth).padStart(12, "0")}`;

/** The API's side: the leave standing, and what each key was answered with. */
let standing: Map<string, Which>;
let byKey: Map<string, string>;
let made = 0;
let goes: Goes = "answered";

function answerTo(url: string, init: RequestInit): Promise<Response> | Response {
  // Who is signed in is unknown, so every action is shown.
  if (url.endsWith("/api/whoami")) return Promise.reject(new TypeError("offline"));
  if (init.method !== "POST") {
    const leave = [...standing].map(([id, which]) => ({
      ...{ id, from: PERIODS[which].from, to: PERIODS[which].to },
      ...{ from_time: null, to_time: null, note: null, jobs: [] },
    }));
    return Response.json({ leave });
  }
  const cancelled = /leave\/([^/]+)\/cancel$/.exec(url)?.[1];
  if (cancelled !== undefined) return Response.json({ cancelled: standing.delete(cancelled) });
  if (goes === "never arrived") return Promise.reject(new TypeError("Failed to fetch"));
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  let id = byKey.get(key);
  if (id === undefined) {
    id = uuid((made += 1));
    byKey.set(key, id);
    const { from } = JSON.parse(init.body as string) as { from: string };
    standing.set(id, from === PERIODS[0].from ? 0 : 1);
  }
  if (goes === "answer lost") return Promise.reject(new TypeError("Failed to fetch"));
  return Response.json({ id, jobs: [] });
}

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

let page: HTMLDivElement;
let root: Root;

const button = (words: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === words,
  );
const press = (words: string) =>
  act(async () => {
    const found = button(words);
    if (found === undefined) throw new Error(`no button says ${words}`);
    found.click();
    await answered();
    await answered();
  });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date("2027-10-01T06:00:00Z"), toFake: ["Date"] });
  vi.stubGlobal("fetch", contractChecked("ops", answerTo));
  standing = new Map();
  byKey = new Map();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What a person at the page would tell of it, by what they pressed and what became of it. */
interface Told {
  /** The leave there is, by its days. */
  there: Which[];
  /** Whether the list drawn is of the leave there is: a colleague's change is not seen until it is read again. */
  isBehind: boolean;
  isOpen: boolean;
  chosen: Which | null;
  saysUnconfirmed: boolean;
  /** Presses nothing was heard of, by their days: whether each landed, and whether that leave still stands. */
  unheard: Map<Which, "never landed" | "stands" | "gone">;
}

const without = (all: Which[], one: Which): Which[] => all.filter((_, at) => at !== all.indexOf(one));

/** Record pressed for the days chosen. The same days after an answer that was lost are the same leave, never a second. */
function recorded(told: Told, chosen: Which): void {
  const before = told.unheard.get(chosen);
  told.isBehind = false;
  if (goes === "never arrived") {
    told.unheard.set(chosen, before ?? "never landed");
    told.saysUnconfirmed = true;
    return;
  }
  const isFirst = before === undefined || before === "never landed";
  if (isFirst) told.there.push(chosen);
  if (goes === "answer lost") {
    told.unheard.set(chosen, isFirst ? "stands" : before);
    told.saysUnconfirmed = true;
    return;
  }
  told.unheard.delete(chosen);
  told.saysUnconfirmed = before === "gone";
  told.isOpen = before === "gone";
}

const seen = new Set<string>();
/** The leave each period's last press made. */
const lastMade = new Map<Which, string>();

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))("records leave once, seed %i", async (seed) => {
  const next = numbers(seed);
  const technician = { id: uuid(900_000 + seed), name: NAME } as TechnicianSummary;
  const told: Told = {
    ...{ there: [], isBehind: false, isOpen: false, chosen: null, saysUnconfirmed: false, unheard: new Map() },
  };
  await act(async () => {
    root.render(createElement(Leave, { technician }));
    await answered();
  });
  const steps: string[] = [];
  for (let step = 0; step < 16; step += 1) {
    const chance = next();
    const which: Which = next() < 0.7 ? 0 : 1;
    if (!told.isOpen && chance < 0.3 && told.there.length > 0 && !told.isBehind) {
      const [oldest] = standing.values();
      if (oldest === undefined) throw new Error("told of leave the API has none of");
      steps.push(`taken back ${String(oldest)}`);
      const { from, to } = PERIODS[oldest];
      await press(copy.takeLabel(copy.period(from, to), NAME));
      told.there = without(told.there, oldest);
      // Leave taken back ends what was unheard: the same days again are new leave.
      told.unheard.clear();
    } else if (!told.isOpen) {
      steps.push("opened");
      await press(copy.addLabel(NAME));
      Object.assign(told, { isOpen: true, chosen: null, saysUnconfirmed: false });
    } else if (told.chosen === null || chance < 0.15) {
      steps.push(`chose ${String(which)}`);
      await chooseDays(DATES.dates, PERIODS[which].typed);
      told.chosen = which;
    } else if (chance < 0.25) {
      steps.push("closed");
      await press("Cancel");
      told.isOpen = false;
    } else if (chance < 0.4 && standing.size > 0) {
      const [[id, gone] = []] = [...standing];
      if (id === undefined || gone === undefined) throw new Error("no leave to take back");
      steps.push(`a colleague took back ${String(gone)}`);
      standing.delete(id);
      told.there = without(told.there, gone);
      told.isBehind = true;
      // Only the leave its own unheard press made: other leave of the same days is another.
      if (told.unheard.get(gone) === "stands" && lastMade.get(gone) === id) {
        told.unheard.set(gone, "gone");
      }
    } else {
      const roll = next();
      goes = roll < 0.45 ? "answered" : roll < 0.75 ? "answer lost" : "never arrived";
      steps.push(`recorded ${String(told.chosen)}, ${goes}`);
      const had = told.unheard.get(told.chosen);
      seen.add(`${goes} after ${had ?? "nothing"}`);
      const were = new Set(standing.keys());
      await press(copy.save);
      const [landed] = [...standing.keys()].filter((id) => !were.has(id));
      if (landed !== undefined) lastMade.set(told.chosen, landed);
      recorded(told, told.chosen);
    }
    const where = `seed ${String(seed)}: ${steps.join("; ")}`;
    expect([...standing.values()].sort(), where).toEqual([...told.there].sort());
    expect(document.querySelector("dialog") !== null, where).toBe(told.isOpen);
    if (told.isOpen) {
      const says = document.querySelector("dialog")?.textContent.includes(copy.errors.unconfirmed);
      expect(says, where).toBe(told.saysUnconfirmed);
    }
    if (!told.isBehind) expect(page.querySelectorAll("li"), where).toHaveLength(told.there.length);
  }
});

it("met every way a press can go, after every way the one before it went unheard", () => {
  const ways = ["answered", "answer lost", "never arrived"].flatMap((way) =>
    ["nothing", "never landed", "stands", "gone"].map((had) => `${way} after ${had}`),
  );
  expect([...seen].sort()).toEqual(ways.sort());
});
