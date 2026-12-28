// A value changed in a step and put back (packages/ui/EditableRow.tsx, packages/ui/Messages.tsx, `anew` in
// packages/web-kit/api.ts) in random orders of what a person may do and of what the API may answer: Undo is there only
// until the next write, and once it is answered the API holds what the step opened with, however many answers were lost
// before. Another act whose answer is lost each time is done once, however often and whenever it is sent again. The API
// here keeps each write's key and answers it again from there, as ours does.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditableRow } from "../../packages/ui/EditableRow.tsx";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { forgetSaid, saidNow } from "../../packages/ui/say.ts";
import { DISMISS, EDITING } from "../../packages/ui/words.ts";
import { createClient } from "../../packages/web-kit/api.ts";
import type { paths } from "../../apps/ops/src/api-schema.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const SEEDS = 24;
const STEPS = 100;
const VALUES = ["30", "45", "60"];
const UNDO = "Undo";

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** What becomes of a write: kept, refused, or kept with its answer lost. */
type Fate = "kept" | "refused" | "lost";
/** What the API holds, and the keys it has answered. */
let held: string;
let keys: Set<string>;
let out: { readonly value: string; readonly key: string; readonly end: (fate: Fate) => void } | null;
let writes: number;
/** How often the other act was done, whose every answer is lost. */
let given: number;

const json = (status: number, body: unknown) => Response.json(body, { status });
function api(url: string, init: RequestInit): Promise<Response> {
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  if (url.includes("/t2/")) {
    if (!keys.has(key)) given += 1;
    keys.add(key);
    return Promise.reject(new TypeError("lost"));
  }
  writes += 1;
  const sent = JSON.parse(typeof init.body === "string" ? init.body : "") as { radius_km: number };
  const value = String(sent.radius_km);
  return new Promise((give, lose) => {
    const end = (fate: Fate) => {
      out = null;
      if (fate === "refused") {
        give(json(403, { error: { code: "not_permitted", request_id: "r" } }));
        return;
      }
      if (!keys.has(key)) held = value;
      keys.add(key);
      if (fate === "lost") lose(new TypeError("lost"));
      else give(json(200, sent));
    };
    out = { value, key, end };
  });
}

let client: ReturnType<typeof createClient<paths>>;
let readAgain: () => void;
function Reach() {
  const [value, setValue] = useState(held);
  readAgain = () => {
    setValue(held);
  };
  return createElement(EditableRow<string>, {
    label: "Reach",
    value: `${value} km`,
    words: EDITING,
    start: () => value,
    save: async (typed) => {
      const answer = await client.post("/api/technicians/{id}/reach", {
        path: { id: "t1" },
        body: { radius_km: Number(typed) },
      });
      if (!answer.ok) return answer.code;
      readAgain();
      return null;
    },
    children: (control, typed, type) =>
      createElement("input", {
        ...control,
        value: typed,
        onChange: (event: { target: { value: string } }) => {
          type(event.target.value);
        },
      }),
  });
}

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", contractChecked("ops", api));
  held = "30";
  keys = new Set();
  out = null;
  writes = 0;
  given = 0;
  client = createClient<paths>({ keyWrites: true, onSending: writeSent });
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render([
      createElement(Messages, { key: "messages", runsUndo: (undo) => client.anew(undo) }),
      createElement(Reach, { key: "row" }),
    ]);
  });
});
afterEach(async () => {
  // A write still out would hold the next one's drawer.
  await answered("kept");
  act(() => {
    root.unmount();
    forgetSaid();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
const box = () => document.querySelector("input");
const turns = () => new Promise((done) => setTimeout(done, 0));
const press = (name: string) =>
  act(async () => {
    const at = button(name);
    if (at === undefined) throw new Error(`no ${name}`);
    at.click();
    await turns();
  });
const type = (value: string) =>
  act(async () => {
    const at = box();
    if (at === null) throw new Error("no box");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(at, value);
    at.dispatchEvent(new Event("input", { bubbles: true }));
    await turns();
  });
const answered = (fate: Fate) =>
  act(async () => {
    out?.end(fate);
    await turns();
  });

/** What is so between two acts. `undo` is what a press on Undo would put back, null with none offered. */
interface World {
  readonly step: { readonly was: string; readonly typed: string; readonly isRefused: boolean } | null;
  readonly sending: "save" | "undo" | null;
  readonly undo: string | null;
  /** What the row reads: the API's own after each answer that came. */
  readonly reads: string;
}
type Choice = readonly [name: string, act: () => Promise<unknown>, after: () => World];

function choices(now: World, value: string): Choice[] {
  const { step, sending } = now;
  const other: Choice = [
    "another act",
    () =>
      act(async () => {
        await client.post("/api/technicians/{id}/reach", { path: { id: "t2" }, body: { radius_km: 5 } });
        await turns();
      }),
    () => (sending === "undo" ? now : { ...now, undo: null }),
  ];
  if (sending === "save" && step !== null)
    return [
      ["kept", () => answered("kept"), () => ({ step: null, sending: null, undo: step.was, reads: held })],
      ["refused", () => answered("refused"), () => ({ ...now, sending: null, step: { ...step, isRefused: true } })],
      ["lost", () => answered("lost"), () => ({ ...now, sending: null, step: { ...step, isRefused: true } })],
      ["type while it sends", () => type(value), () => now],
    ];
  if (sending === "undo")
    return [
      ["put back", () => answered("kept"), () => ({ ...now, sending: null, undo: null, reads: held })],
      ["not put back", () => answered("refused"), () => ({ ...now, sending: null, undo: null })],
      ["put back, its answer lost", () => answered("lost"), () => ({ ...now, sending: null, undo: null })],
      other,
      ...(step === null ? [] : [["save too soon", () => press(EDITING.save), () => now] as const]),
    ];
  const undo: Choice[] = now.undo === null ? [] : [["undo", () => press(UNDO), () => ({ ...now, sending: "undo" })]];
  if (step === null)
    return [
      [
        "change",
        () => press(`${EDITING.change} Reach`),
        () => ({ ...now, step: { was: now.reads, typed: now.reads, isRefused: false } }),
      ],
      // What an answer that was lost had written is seen from here.
      [
        "read the page again",
        () =>
          act(async () => {
            readAgain();
            await turns();
          }),
        () => ({ ...now, reads: held }),
      ],
      other,
      ...undo,
    ];
  const sends = step.isRefused || step.typed !== step.was;
  return [
    ["type", () => type(value), () => ({ ...now, step: { ...step, typed: value } })],
    ["type", () => type(value), () => ({ ...now, step: { ...step, typed: value } })],
    [
      "save",
      () => press(EDITING.save),
      () => (sends ? { ...now, sending: "save", undo: null } : { ...now, step: null }),
    ],
    ["cancel", () => press(DISMISS.cancel), () => ({ ...now, step: null })],
    other,
    // The message stands over the page with a step open too.
    ...undo,
  ];
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "puts back what the step opened with, and offers it until the next write, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const done: string[] = [];
    let now: World = { step: null, sending: null, undo: null, reads: held };
    for (let step = 0; step < STEPS; step += 1) {
      const value = VALUES[Math.floor(next() * VALUES.length)] ?? "";
      const all = choices(now, value);
      const chosen = all[Math.floor(next() * all.length)];
      if (chosen === undefined) throw new Error("nothing to do");
      const [name, does, after] = chosen;
      done.push(name.startsWith("type") ? `${name} ${value}` : name);
      const before = { writes, back: now.undo };
      await does();
      now = after();
      const order = done.join(", ");
      expect(box()?.value ?? null, order).toBe(now.step?.typed ?? null);
      expect(document.body.textContent, order).toContain(`${now.reads} km`);
      expect(saidNow()?.undo !== undefined, order).toBe(now.undo !== null);
      expect(out !== null, order).toBe(now.sending !== null);
      expect(writes - before.writes, order).toBe(name === "undo" || (name === "save" && now.sending !== null) ? 1 : 0);
      expect(given, order).toBe(done.includes("another act") ? 1 : 0);
      if (name.startsWith("put back")) expect(held, order).toBe(before.back);
    }
  },
);
