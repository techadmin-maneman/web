// One row whose value comes only by the read after its save (packages/ui/EditableRow.tsx, packages/ui/one-undo.ts,
// packages/web-kit/putting-back.ts), in random orders of what a person does, what the API answers, a read that fails,
// a page left and a computer that slept. Whatever the order: what is said to be saved is what the API holds, and an Undo
// is offered only to what it held as the step was opened, and gives back that. The API here answers a key it has had
// again from there, as ours does.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditableRow } from "../../packages/ui/EditableRow.tsx";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { hush, saidNow } from "../../packages/ui/say.ts";
import { dataChanged, forgetKept, readNow, useLoad } from "../../packages/ui/useLoad.ts";
import { DISMISS, EDITING, TOO_LATE } from "../../packages/ui/words.ts";
import { createClient } from "../../packages/web-kit/api.ts";
import { puttingBack } from "../../packages/web-kit/putting-back.ts";
import type { paths } from "../../apps/ops/src/api-schema.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const SEEDS = 24;
const STEPS = 80;
const VALUES = ["North", "West", "South"];
const CITY = { name: "Gurgaon", state_code: "06", state: "Haryana", served: true, active: true };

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
let held: string;
let keys: Set<string>;
let out: ((fate: Fate) => void)[];
let isUnread: boolean;
/** What the page last read, and so shows. */
let lastRead: string;

const json = (status: number, body: unknown) => Response.json(body, { status });
function api(_url: string, init: RequestInit): Promise<Response> {
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  const sent = JSON.parse(typeof init.body === "string" ? init.body : "") as { zone: string };
  return new Promise((give, lose) => {
    out.push((fate) => {
      out = [];
      if (fate === "refused") {
        give(json(403, { error: { code: "not_permitted", request_id: "r" } }));
        return;
      }
      if (!keys.has(key)) held = sent.zone;
      keys.add(key);
      if (fate === "lost") lose(new TypeError("lost"));
      else give(json(200, { city: { ...sent, sort: 1 } }));
    });
  });
}

let client: ReturnType<typeof createClient<paths>>;
const load = () => {
  if (isUnread) return Promise.resolve({ ok: false as const, status: 503, code: "unknown", fields: [] });
  lastRead = held;
  return Promise.resolve({ ok: true as const, body: held });
};

function Row() {
  const [loaded, , , reread] = useLoad(load as never);
  if (loaded.state !== "loaded") return null;
  const zone = loaded.value as string;
  return createElement(EditableRow<string>, {
    label: "zone",
    value: zone,
    words: EDITING,
    start: () => zone,
    rereads: true,
    save: async (typed) => {
      const answer = await client.patch("/api/cities/{name}", {
        path: { name: CITY.name },
        body: { ...CITY, zone: typed },
      });
      if (!answer.ok) return answer.code;
      await reread();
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
const turns = () => vi.advanceTimersByTimeAsync(1);
beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.stubGlobal("fetch", contractChecked("ops", api));
  forgetKept();
  [held, keys, out, isUnread] = ["North", new Set(), [], false];
  const back = puttingBack();
  client = createClient<paths>({ keyWrites: true, onSending: writeSent, onWrite: dataChanged, turns: back });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  await act(async () => {
    root.render([
      createElement(Messages, { key: "messages", undoes: oneUndo(back.anew, back.fresh) }),
      createElement(Row, { key: "row" }),
    ]);
    await turns();
  });
});
afterEach(async () => {
  await answered("refused");
  act(() => {
    const said = saidNow();
    if (said !== null) hush(said);
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const box = () => document.querySelector("input");
const press = (name: string) =>
  act(async () => {
    const at = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
    );
    if (at === undefined) throw new Error(`no ${name}`);
    at.click();
    await turns();
  });
const type = (value: string) =>
  act(async () => {
    const at = box();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(at, value);
    at?.dispatchEvent(new Event("input", { bubbles: true }));
    await turns();
  });
const answered = (fate: Fate) =>
  act(async () => {
    out[0]?.(fate);
    await turns();
    await turns();
  });
const read = () =>
  act(async () => {
    void readNow(() => undefined);
    await turns();
  });
const hide = () =>
  act(async () => {
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    hidden.mockRestore();
    await turns();
  });
const isOffered = () => saidNow()?.undo !== undefined;
const shown = () => page.querySelector("dd")?.textContent ?? page.textContent;

interface Opened {
  readonly box: string;
  readonly held: string;
}
/** How often the runs reached what they are for. */
const reached = { undone: 0, stale: 0, slept: 0 };

/** One person's run: what they do next, chosen by the numbers, each act checked as it ends. */
function aRun(next: () => number) {
  let opened: Opened = { box: held, held };
  let last: string | null = null;
  let atSave = held;
  let isUndoing = false;
  const change = async () => {
    await press(`${EDITING.change} zone`);
    opened = { box: box()?.value ?? "", held };
    if (opened.box !== held) reached.stale += 1;
  };
  const save = async () => {
    const isOwed = box()?.value !== held;
    atSave = lastRead;
    await press(EDITING.save);
    if (isOwed) expect(out).toHaveLength(1);
  };
  const saved = async () => {
    const typed = box()?.value;
    await answered("kept");
    expect([held, box()]).toEqual([typed, null]);
    const isTrue = opened.box === opened.held;
    if (isOffered()) expect(isTrue).toBe(true);
    else expect(isTrue && opened.box !== last).toBe(false);
    last = atSave;
  };
  const unread = async () => {
    isUnread = true;
    await saved();
    isUnread = false;
  };
  const lost = async () => {
    await answered("lost");
    await read();
  };
  const undo = async () => {
    await press("Undo");
    expect(out).toHaveLength(1);
    isUndoing = true;
  };
  const undone = async () => {
    await answered("kept");
    [isUndoing, last] = [false, null];
    reached.undone += 1;
    expect([held, shown()]).toEqual([opened.box, expect.stringContaining(held)]);
  };
  const notUndone = async () => {
    await answered("refused");
    isUndoing = false;
  };
  const slept = async () => {
    vi.setSystemTime(Date.now() + 60_001);
    await press("Undo");
    reached.slept += 1;
    expect([out.length, saidNow()?.words]).toEqual([0, `zone: ${TOO_LATE}`]);
  };
  const left = async () => {
    await hide();
    expect(isOffered()).toBe(false);
  };
  const types = VALUES.map((value) => ({ [`type ${value}`]: () => type(value) }));
  const now = (): Readonly<Record<string, () => Promise<unknown>>> => {
    if (isUndoing) return { undone, notUndone };
    if (out.length > 0) return { saved, unread, refused: () => answered("refused"), lost };
    if (box() !== null) return Object.assign({ save, "save again": save, cancel: () => press(DISMISS.cancel) }, ...types) as never; // prettier-ignore
    return { change, "change it": change, read, ...(isOffered() ? { undo, "undo it": undo, slept, left } : {}) };
  };
  return () => {
    const all = Object.entries(now());
    const [name, does] = all[Math.floor(next() * all.length)] ?? all[0] ?? ["nothing", () => Promise.resolve()];
    return [name, does] as const;
  };
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "says saved only of what is held, and goes back only to what was, seed %i",
  async (seed) => {
    const choose = aRun(numbers(seed));
    const done: string[] = [];
    for (let step = 0; step < STEPS; step += 1) {
      const [name, does] = choose();
      done.push(name);
      try {
        await does();
      } catch (error) {
        throw new Error(`after ${done.join(", ")}`, { cause: error });
      }
    }
  },
);

it("reached an Undo, a row that was stale and a computer that slept, many times", () => {
  expect(Math.min(...Object.values(reached))).toBeGreaterThan(10);
});
