// One Undo at a time (packages/ui/one-undo.ts, packages/ui/useLoad.ts's `readNow`, packages/web-kit/putting-back.ts) in
// random orders of what a person may do and of what the API may answer. One record is changed by two rows, by a press
// that sends it whole and by one that reads first; its page may be left by a link and opened again. Whatever the order,
// no write holds a value the API no longer has but the one it changes, and nothing is sent beside an Undo. Another act
// whose answer is lost each time is done once. The API here keeps each write's key and answers it again from there, as
// ours does.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Button } from "../../packages/ui/Button.tsx";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { CancelButton } from "../../packages/ui/CancelButton.tsx";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { say, saidNow } from "../../packages/ui/say.ts";
import { useOneAtATime } from "../../packages/ui/useOneAtATime.ts";
import { dataChanged, forgetKept, readNow, useLoad } from "../../packages/ui/useLoad.ts";
import { DISMISS, EDITING } from "../../packages/ui/words.ts";
import { createClient } from "../../packages/web-kit/api.ts";
import { puttingBack } from "../../packages/web-kit/putting-back.ts";
import type { paths } from "../../apps/ops/src/api-schema.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const SEEDS = 24;
const STEPS = 60;
const VALUES = ["North", "West", "South"];
const FIELDS = ["zone", "state"] as const;
type Field = (typeof FIELDS)[number];
interface City {
  readonly name: string;
  readonly state_code: string;
  readonly state: string;
  readonly zone: string;
  readonly served: boolean;
  readonly active: boolean;
}
const FIRST: City = { name: "Gurgaon", state_code: "06", state: "North", zone: "North", served: true, active: true };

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
let held: City;
let keys: Set<string>;
let out: ((fate: Fate) => void)[];
/** Whether the write now out is an Undo's; what was sent beside one, or held a value the API had no more. */
let isUndoing: boolean;
let wrong: string[];
/** What the write under way changes. */
let changes: keyof City;
/** How often the other act was done, whose every answer is lost. */
let given: number;
let counted: () => void;

const json = (status: number, body: unknown) => Response.json(body, { status });
function api(url: string, init: RequestInit): Promise<Response> {
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  if (isUndoing && out.length > 0) wrong.push(`${url} beside an Undo`);
  if (url.includes("/t2/")) {
    if (!keys.has(key)) given += 1;
    keys.add(key);
    return Promise.reject(new TypeError("lost"));
  }
  const sent = JSON.parse(typeof init.body === "string" ? init.body : "") as City;
  for (const each of Object.keys(sent) as (keyof City)[]) {
    if (each !== changes && sent[each] !== held[each]) wrong.push(`${each} ${String(sent[each])} sent again`);
  }
  return new Promise((give, lose) => {
    out.push((fate) => {
      out = [];
      if (fate === "refused") {
        give(json(403, { error: { code: "not_permitted", request_id: "r" } }));
        return;
      }
      if (!keys.has(key)) held = sent;
      keys.add(key);
      if (fate === "lost") lose(new TypeError("lost"));
      else give(json(200, { city: { ...sent, sort: 1 } }));
    });
  });
}

let client: ReturnType<typeof createClient<paths>>;
const load = () => Promise.resolve({ ok: true as const, body: held });

/** A value changed behind its pencil, whose Save says "Saved" with an Undo that sends what its box opened with. */
function Row(props: { field: Field; value: string; save: (typed: string) => Promise<string | null> }) {
  const { field, value, save } = props;
  const [open, setOpen] = useState<{ readonly was: string; readonly typed: string; readonly isSent: boolean } | null>(
    null,
  );
  const [busy, once] = useOneAtATime();
  if (open === null) {
    const pencil = () => {
      setOpen({ was: value, typed: value, isSent: false });
    };
    const name = `${EDITING.change} ${field}`;
    return [value, createElement(Button, { key: "b", variant: "secondary", children: name, onClick: pencil })];
  }
  const keep = () =>
    void once(async () => {
      if (open.isSent || open.typed !== open.was) {
        const refused = await save(open.typed);
        if (refused !== null) {
          setOpen((now) => now && { ...now, isSent: true });
          return;
        }
        say({ words: EDITING.saved, undo: () => save(open.was), passing: true });
      }
      setOpen(null);
    });
  return [
    value,
    createElement("input", {
      key: "i",
      value: open.typed,
      onChange: (event: { target: { value: string } }) => {
        if (!busy) setOpen({ ...open, typed: event.target.value });
      },
    }),
    createElement(CancelButton, {
      key: "c",
      onClick: () => {
        setOpen(null);
      },
    }),
    createElement(Button, { key: "s", variant: "primary", busy, children: EDITING.save, onClick: keep }),
  ];
}

function Record() {
  const [loaded, , , reread] = useLoad(load);
  const [, once] = useOneAtATime();
  if (loaded.state !== "loaded") return null;
  const city = loaded.value;
  const send = async (change: Partial<City>) => {
    const body = { ...city, ...change };
    const answer = await client.patch("/api/cities/{name}", { path: { name: "Gurgaon" }, body });
    if (!answer.ok) return answer.code;
    await reread();
    return null;
  };
  const press = (name: string, does: () => Promise<unknown>) => {
    const onClick = () =>
      void once(async () => {
        await does();
      });
    return createElement(Button, { key: name, variant: "secondary", children: name, onClick });
  };
  return [
    ...FIELDS.map((field) =>
      createElement(Row, { key: field, field, value: city[field], save: (typed) => send({ [field]: typed }) }),
    ),
    press("Move", () => send({ served: !city.served })),
    press("Count", async () => {
      await new Promise<void>((done) => {
        counted = done;
      });
      await send({ active: !city.active });
    }),
  ];
}
function Pages() {
  const [isOpen, setIsOpen] = useState(true);
  const go = () => {
    setIsOpen(!isOpen);
  };
  return [
    createElement("a", { key: "a", id: "link", onClick: go }),
    isOpen && createElement(Record, { key: "record" }),
  ];
}

let page: HTMLElement;
let root: Root;
const turns = () => new Promise((done) => setTimeout(done, 0));
beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", contractChecked("ops", api));
  forgetKept();
  held = FIRST;
  keys = new Set();
  out = [];
  isUndoing = false;
  wrong = [];
  given = 0;
  const back = puttingBack();
  client = createClient<paths>({ keyWrites: true, onSending: writeSent, onWrite: dataChanged, turns: back });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  await act(async () => {
    root.render([
      createElement(Messages, { key: "messages", undoes: oneUndo(back.anew) }),
      createElement(Pages, { key: "pages" }),
    ]);
    await turns();
  });
});
afterEach(async () => {
  // Work still under way would be taken for the next one's.
  counted();
  await act(turns);
  await answered("refused");
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});
counted = () => undefined;

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
const box = () => document.querySelector("input");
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
    out[0]?.(fate);
    await turns();
    await turns();
  });
/** A lost Save leaves the page as it was, as on main: here the person looks before going on. */
const lostThenRead = async () => {
  await answered("lost");
  await act(readNow);
};
const link = () =>
  act(async () => {
    page.querySelector<HTMLElement>("#link")?.click();
    await turns();
  });
/** Sent with no press, and not waited for: beside an Undo it waits its turn. */
const other = () =>
  act(async () => {
    void client.post("/api/technicians/{id}/reach", { path: { id: "t2" }, body: { radius_km: 5 } });
    await turns();
  });

interface Step {
  readonly field: Field;
  readonly was: string;
  readonly typed: string;
  readonly isRefused: boolean;
}
/** What is so between two acts. `undo` is what a press on Undo would put back, null with none offered. */
interface World {
  readonly step: Step | null;
  readonly sending: "save" | "undo" | "press" | "read" | null;
  readonly undo: { readonly field: Field; readonly was: string } | null;
  readonly isOpen: boolean;
}
type Choice = readonly [name: string, does: () => Promise<unknown>, after: () => World];

function whileSending(now: World): Choice[] {
  const { step, sending } = now;
  if (sending === "read")
    return [["counted", () => act(async () => { counted(); await turns(); }), () => ({ ...now, sending: "press" })]]; // prettier-ignore
  const idle = { ...now, sending: null };
  if (sending === "press")
    return [
      ["done", () => answered("kept"), () => idle],
      ["not done", () => answered("refused"), () => idle],
      ["done, its answer lost", lostThenRead, () => idle],
    ];
  if (sending === "save" && step !== null) {
    const refused = { ...idle, step: { ...step, isRefused: true } };
    return [
      ["kept", () => answered("kept"), () => ({ ...idle, step: null, undo: step })],
      ["refused", () => answered("refused"), () => refused],
      ["lost", lostThenRead, () => refused],
      ["type while it sends", () => type("South"), () => now],
    ];
  }
  const pressed = now.isOpen ? ["Move", "Count", `${EDITING.change} zone`] : [];
  return [
    ["put back", () => answered("kept"), () => idle],
    ["not put back", () => answered("refused"), () => idle],
    ["put back, its answer lost", () => answered("lost"), () => idle],
    ["another act too soon", other, () => now],
    ["a link", link, () => ({ ...now, isOpen: !now.isOpen })],
    ...pressed.map((name) => [`${name} too soon`, () => press(name), () => now] as const),
  ];
}

function choices(now: World, value: string): Choice[] {
  const { step, sending, undo } = now;
  if (sending !== null) return whileSending(now);
  const another: Choice = ["another act", other, () => ({ ...now, undo: null })];
  if (step !== null) {
    const sends = step.isRefused || step.typed !== step.was;
    const typing: Choice = ["type", () => type(value), () => ({ ...now, step: { ...step, typed: value } })];
    return [
      ...[typing, typing, another],
      ["save", () => press(EDITING.save), () => (sends ? { ...now, sending: "save" } : { ...now, step: null })],
      ["cancel", () => press(DISMISS.cancel), () => ({ ...now, step: null })],
    ];
  }
  const onPage: Choice[] = FIELDS.map((field) => [
    `change ${field}`,
    () => press(`${EDITING.change} ${field}`),
    () => ({ ...now, undo: null, step: { field, was: held[field], typed: held[field], isRefused: false } }),
  ]);
  const presses: Choice[] = [
    ["Move", () => press("Move"), () => ({ ...now, undo: null, sending: "press" })],
    ["Count", () => press("Count"), () => ({ ...now, undo: null, sending: "read" })],
  ];
  return [
    another,
    ["a link", link, () => ({ ...now, isOpen: !now.isOpen })],
    ...(now.isOpen ? onPage : []),
    ...(now.isOpen ? presses : []),
    // As often as all the rest: it is what is tested.
    ...(undo === null ? [] : Array.from({ length: 4 }, (): Choice => ["undo", () => press("Undo"), () => ({ ...now, undo: null, sending: "undo" })])), // prettier-ignore
  ];
}

const CHANGES: Readonly<Record<string, keyof City>> = { Move: "served", Count: "active" };

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "never sends a value taken back, nor anything beside an Undo, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const done: string[] = [];
    let now: World = { step: null, sending: null, undo: null, isOpen: true };
    let back: World["undo"] = null;
    for (let step = 0; step < STEPS; step += 1) {
      const value = VALUES[Math.floor(next() * VALUES.length)] ?? "";
      const all = choices(now, value);
      const chosen = all[Math.floor(next() * all.length)];
      if (chosen === undefined) throw new Error("nothing to do");
      const [name, does, after] = chosen;
      done.push(name === "type" ? `type ${value}` : name);
      if (name === "undo") back = now.undo;
      changes = CHANGES[name] ?? (name === "undo" ? back?.field : now.step?.field) ?? changes;
      isUndoing = now.sending === "undo" || name === "undo";
      await does();
      now = after();
      isUndoing = now.sending === "undo";
      const order = done.join(", ");
      expect(wrong, order).toEqual([]);
      expect(box()?.value ?? null, order).toBe(now.step?.typed ?? null);
      expect(saidNow()?.undo !== undefined, order).toBe(now.undo !== null || now.sending === "undo");
      expect(out.length, order).toBe(now.sending === null || now.sending === "read" ? 0 : 1);
      expect(given, order).toBeLessThanOrEqual(1);
      if (name.startsWith("put back") && back !== null) expect(held[back.field], order).toBe(back.was);
      if (now.sending === null && now.isOpen) for (const field of FIELDS) expect(page.textContent, order).toContain(held[field]); // prettier-ignore
    }
  },
);
