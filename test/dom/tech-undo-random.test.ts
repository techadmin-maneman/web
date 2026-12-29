// A kit request taken back and put back again (apps/tech/src/kit/Requested.tsx, packages/ui/one-undo.ts), in random
// orders of what a technician may do and of what the API may answer: a put back that fails, is refused, or lands with
// its answer lost, one asked elsewhere meanwhile, another press, and an SOS at any moment. Whatever the order, the
// message offers to put it back while it may, the request that stands is the one the person was told of, and nothing
// but the SOS is sent beside an Undo, which never waits for it.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, putBack } from "../../apps/tech/src/api.ts";
import { kit as copy } from "../../apps/tech/src/content.ts";
import { Requested } from "../../apps/tech/src/kit/Requested.tsx";
import { Button } from "../../packages/ui/Button.tsx";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { saidNow } from "../../packages/ui/say.ts";
import { forgetKept, useLoad } from "../../packages/ui/useLoad.ts";
import { SAID } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const SEEDS = 24;
const STEPS = 40;
const MINE = "d2000000-0000-4000-8000-000000000001";
const NEWER = "d2000000-0000-4000-8000-000000000002";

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

/** What becomes of a write: done, failed with nothing done, done with its answer lost, or that and every read after it. */
type Fate = "done" | "failed" | "lost" | "cut off";
/** The request open at the API, and whether one was asked after ours. */
let open: string | null;
let isOvertaken: boolean;
/** Whether ops declined it, and whether the phone has no signal. */
let isDeclined: boolean;
let isCutOff: boolean;
let out: ((fate: Fate) => void) | null;
let isUndoing: boolean;
let alarms: number;
let wrong: string[];

const kitNow = () => ({
  ...{ today: "2026-12-08", held: [], coming: [], returned: [], forecast: [], visits: 0, pieces: [] },
  ...{ deliveries: [], tools: [], check_by: null, items: [] },
  asked:
    open === null
      ? null
      : { id: open, asked_at: "2026-12-08T05:00:00.000Z", reason: "running_low", note: null, items: [] },
});
const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });

function answer(url: string, init: RequestInit): Promise<Response> {
  if ((init.method ?? "GET") === "GET")
    return isCutOff ? Promise.reject(new TypeError("cut off")) : Promise.resolve(Response.json(kitNow()));
  if (url.endsWith("/sos")) {
    alarms += 1;
    return Promise.reject(new TypeError("lost"));
  }
  if (isUndoing && out !== null) wrong.push(`${url} beside an Undo`);
  return new Promise((give, lose) => {
    out = (fate) => {
      out = null;
      const isRestore = url.endsWith("/restore");
      if (fate === "failed") give(refusal("internal_error", 500));
      else if (isRestore ? isOvertaken : isDeclined) give(refusal("not_changeable", 409));
      else if (isRestore && open === MINE) give(refusal("not_found", 404));
      else {
        open = isRestore ? MINE : null;
        isCutOff = fate === "cut off";
        if (fate !== "done") lose(new TypeError("lost"));
        else give(Response.json(kitNow()));
      }
    };
  });
}

function Kit() {
  const [loaded, , setAfter] = useLoad(api.kit);
  if (loaded.state !== "loaded") return null;
  const { asked, today } = loaded.value;
  return [
    asked !== null && createElement(Requested, { key: asked.id, asked, today, offline: false, onCancelled: setAfter }),
    createElement(Button, { key: "other", variant: "secondary", children: "Other", onClick: () => undefined }),
  ];
}

let page: HTMLElement;
let root: Root;
const turn = () => new Promise((done) => setTimeout(done, 0));
const turns = () =>
  act(async () => {
    await turn();
    await turn();
    await turn();
  });
beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", contractChecked("tech", answer));
  forgetKept();
  open = MINE;
  isOvertaken = false;
  isDeclined = false;
  isCutOff = false;
  out = null;
  isUndoing = false;
  alarms = 0;
  wrong = [];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  act(() => {
    root.render([
      createElement(Messages, { key: "messages", undoes: oneUndo(putBack) }),
      createElement(Kit, { key: "kit" }),
    ]);
  });
  await turns();
});
afterEach(async () => {
  out?.("failed");
  await turns();
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const button = (...names: readonly string[]) =>
  [...document.querySelectorAll("button")].find((each) => names.includes(each.textContent.trim()));
const press =
  (...names: readonly string[]) =>
  async () => {
    const at = button(...names);
    if (at === undefined) throw new Error(`no ${names.join(" or ")}`);
    act(() => {
      at.click();
    });
    await turns();
  };
const answered = (fate: Fate) => async () => {
  out?.(fate);
  await turns();
};
const alarm = async () => {
  void api.sos(crypto.randomUUID(), null, null);
  await turns();
};
const decline = async () => {
  [open, isDeclined] = [null, true];
  await turns();
};
const askElsewhere = async () => {
  [open, isOvertaken] = [NEWER, true];
  await turns();
};

/** Pressed once there is signal again. */
const undoes = () => {
  isCutOff = false;
  return press(SAID.undo, SAID.again)();
};

/** What is so between two acts: what is on its way, and whether the message offers to put it back. */
interface World {
  readonly sending: "cancel" | "undo" | null;
  readonly isOffered: boolean;
  /** Which request the page shows. */
  readonly shown: string | null;
  readonly alarms: number;
}
type Choice = readonly [name: string, does: () => Promise<unknown>, after: () => World];

/** `isLate`: what ends a run, one asked elsewhere or declined, comes in its second half. */
function choices(now: World, isLate: boolean): Choice[] {
  const sos: Choice = ["an SOS", alarm, () => ({ ...now, alarms: now.alarms + 1 })];
  const idle = { ...now, sending: null };
  const asked: Choice[] = !isLate || isOvertaken || open !== null ? [] : [["asked elsewhere", askElsewhere, () => now]];
  if (now.sending === "cancel")
    return [
      sos,
      ["cancelled", answered("done"), () => ({ ...idle, shown: isDeclined ? open : null, isOffered: !isDeclined })],
      ["not cancelled", answered("failed"), () => idle],
    ];
  if (now.sending === "undo") {
    const cutOff: Choice = ["cut off", answered("cut off"), () => ({ ...idle, isOffered: true })];
    const back = { ...idle, shown: open ?? MINE, isOffered: false };
    // One that failed is put back only where that same request stands; else it is offered again.
    const again = { ...idle, shown: open, isOffered: true };
    return [
      ...[sos, ...asked],
      ["put back", answered("done"), () => back],
      ["put back, its answer lost", answered("lost"), () => back],
      // One that landed the first time is there to be read, whatever its second try is told.
      ["not put back", answered("failed"), () => (open === MINE ? back : again)],
      ...(isOvertaken || open === MINE ? [] : [cutOff, cutOff, cutOff]),
      ["another press too soon", press("Other"), () => now],
    ];
  }
  const undo: Choice = ["undo", undoes, () => ({ ...now, sending: "undo" })];
  // It is tried again as soon as there is signal: what is tested.
  if (isCutOff) return [sos, undo];
  return [
    ...[sos, ...asked],
    ["another press", press("Other"), () => ({ ...now, isOffered: false })],
    ...(now.isOffered ? Array.from({ length: 8 }, () => undo) : []),
    ...(isLate && now.shown === MINE && open === MINE ? [["declined by ops", decline, () => now] as Choice] : []),
    ...(now.shown === MINE
      ? [["cancel", press(copy.requested.cancel), () => ({ ...now, isOffered: false, sending: "cancel" })] as Choice]
      : []),
  ];
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "is put back, or offered again, and an SOS never waits, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const done: string[] = [];
    let now: World = { sending: null, isOffered: false, shown: MINE, alarms: 0 };
    for (let step = 0; step < STEPS; step += 1) {
      const all = choices(now, step > STEPS / 2);
      const [name, does, after] = all[Math.floor(next() * all.length)] ?? [];
      if (name === undefined || does === undefined || after === undefined) throw new Error("nothing to do");
      done.push(name);
      isUndoing = now.sending === "undo";
      await does();
      now = after();
      const order = `${done.join(", ")}: ${document.body.textContent}`;
      expect(wrong, order).toEqual([]);
      expect(alarms, order).toBe(now.alarms);
      expect(out !== null, order).toBe(now.sending !== null);
      expect(saidNow()?.undo !== undefined, order).toBe(now.isOffered || now.sending === "undo");
      // The page reads itself again a while after a write: it may already show what the API holds by now.
      const isShown = button(copy.requested.cancel) !== undefined;
      if (isShown !== (now.shown !== null)) {
        expect(isShown, order).toBe(open !== null);
        now = { ...now, shown: open };
      }
      if (name.startsWith("put back")) {
        expect(open, order).toBe(isOvertaken ? NEWER : MINE);
        expect(saidNow()?.words === copy.request.changed, order).toBe(isOvertaken);
      }
    }
  },
);
