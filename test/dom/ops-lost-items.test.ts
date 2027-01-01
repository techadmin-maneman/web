// Items sent to a technician whose answer never came (apps/ops/src/kit-templates/SendItems.tsx, lost-items.ts): pressed
// again in the same drawer they go once; from a drawer opened since, the API says whether they went, and the page asks
// before it sends any more. The API here does each ID once (test/worker/inventory/kit-deliveries.test.ts) and plays a
// success back under the key it went with (src/http/idempotency.ts), as ours does.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { kits } from "../../apps/ops/src/content/kits.ts";
import { SendItems } from "../../apps/ops/src/kit-templates/SendItems.tsx";
import { forgetLost } from "../../apps/ops/src/kit-templates/lost-items.ts";
import { KITS, NO_ITEMS } from "../../e2e/ops/fixtures/kits.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";
import { seeded } from "./seeded.ts";

openDialogsAsJsdomCan();
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const WHO = "tech-1";
const copy = kits.send;
const KIT = { ...NO_ITEMS, has_kit: true };
/** Noon in India on a Monday. */
const MONDAY = Date.parse("2026-09-21T06:30:00.000Z");

/** What becomes of each sending, in order: done and answered; done, its answer lost; never there; or refused, its place no longer theirs to send from. */
let how: ("ok" | "landed" | "never" | "refused")[];
/** The IDs written, each once, and what the drawer was told. */
let written: string[];
/** The keys whose success is kept. */
let keys: Set<string>;
let told: number;
let page: HTMLElement;
let root: Root;
let opened: number;

const refused = (status: number, error: { readonly code: string; readonly fields?: readonly string[] }) =>
  Promise.resolve(Response.json({ error: { ...error, request_id: "r-1" } }, { status }));

function api(url: string, init: RequestInit): Promise<Response> {
  if (init.method !== "POST") return Promise.resolve(Response.json(url.endsWith("/kit-templates") ? KITS : KIT));
  const does = how.shift() ?? "ok";
  if (does === "never") return Promise.reject(new TypeError("lost"));
  if (does === "refused") return refused(400, { code: "invalid_request", fields: ["from"] });
  const body = JSON.parse(init.body as string) as { id: string; unless_sent?: boolean };
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  const isSent = !keys.has(key) && written.includes(body.id);
  const isRefused = isSent && body.unless_sent === true;
  if (!isSent && !keys.has(key)) written.push(body.id);
  if (!isRefused) keys.add(key);
  if (does === "landed") return Promise.reject(new TypeError("lost"));
  return isRefused ? refused(409, { code: "already_sent" }) : Promise.resolve(Response.json(KIT));
}

beforeEach(() => {
  [how, written, told, opened] = [[], [], 0, 0];
  keys = new Set();
  forgetLost(WHO);
  vi.useFakeTimers({ toFake: ["Date"], now: MONDAY });
  vi.stubGlobal("fetch", contractChecked("ops", api));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const press = async (name: string) => {
  const at = [...document.querySelectorAll("button")].find((each) => each.textContent === name);
  if (at === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    at.click();
    await answered();
  });
};
const answersNow = () => [...document.querySelectorAll<HTMLButtonElement>(`[role="group"] button`)];
/** Presses an answer of the question standing now: No, then Yes. */
const answer = async (at: 0 | 1) => {
  const button = answersNow()[at];
  if (button === undefined) throw new Error("nothing is asked");
  await act(async () => {
    button.click();
    await answered();
  });
};
const said = () => document.querySelector("[data-question]")?.textContent ?? "";

/** A drawer opened anew, one of an item in it, and Send pressed: the question stands. */
async function ask(): Promise<void> {
  opened += 1;
  const form = createElement(SendItems, {
    technicianId: WHO,
    onSent: () => {
      told += 1;
    },
    onCancel: () => undefined,
  });
  const drawer = createElement(Drawer, { key: opened, title: copy.open, onClose: () => undefined, children: form });
  await act(async () => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, drawer));
    await answered();
  });
  await press(copy.addLine);
  await press(copy.send);
  expect(said()).toContain(copy.asked(1));
}

it("sends once what is pressed again in the drawer its answer was lost in", async () => {
  how = ["landed"];
  await ask();
  await answer(1);
  expect([written.length, told]).toEqual([1, 0]);
  await answer(1);
  expect([written.length, told]).toEqual([1, 1]);
});

it("asks before it sends more where the first went, and sends them under an ID of their own", async () => {
  how = ["landed"];
  await ask();
  await answer(1);
  await ask();
  expect(said()).not.toContain(copy.already(null));
  await answer(1);
  // Nothing more went, and nothing is said to have.
  expect([written.length, told]).toEqual([1, 0]);
  expect(said()).toContain(copy.askedMore(1));
  expect(said()).toContain(copy.already(null));
  await answer(1);
  expect([new Set(written).size, told]).toEqual([2, 1]);
  // The next is a sending like any other.
  await ask();
  await answer(1);
  expect([new Set(written).size, told]).toEqual([3, 2]);
});

it("sends nothing more at No, and names the day the first went", async () => {
  how = ["landed"];
  await ask();
  await answer(1);
  vi.setSystemTime(MONDAY + 24 * 60 * 60 * 1000);
  await ask();
  await answer(1);
  expect(said()).toContain(copy.already("Mon 21 Sep"));
  await answer(0);
  expect(answersNow()).toEqual([]);
  expect([written.length, told]).toEqual([1, 0]);
});

it("sends one that never went from a drawer opened since, and asks nothing more", async () => {
  how = ["never"];
  await ask();
  await answer(1);
  await ask();
  await answer(1);
  expect([written.length, told]).toEqual([1, 1]);
});

it("still asks where a press between was refused, which leaves the first as it was", async () => {
  how = ["landed", "refused"];
  await ask();
  await answer(1);
  await answer(1);
  await ask();
  await answer(1);
  expect(said()).toContain(copy.askedMore(1));
  expect([written.length, told]).toEqual([1, 0]);
});

it("asks in a third drawer where the second's press is the one that went", async () => {
  how = ["never", "landed"];
  await ask();
  await answer(1);
  await ask();
  await answer(1);
  await ask();
  await answer(1);
  expect(said()).toContain(copy.askedMore(1));
  expect([written.length, told]).toEqual([1, 0]);
  await answer(1);
  expect([written.length, told]).toEqual([2, 1]);
});

it("sends once what is pressed again in a second drawer that sent it", async () => {
  how = ["never", "landed"];
  await ask();
  await answer(1);
  await ask();
  await answer(1);
  await answer(1);
  expect([written.length, told]).toEqual([1, 1]);
});

it("sends a second once whose own answer is lost", async () => {
  how = ["landed", "ok", "landed"];
  await ask();
  await answer(1);
  await ask();
  await answer(1);
  await answer(1);
  expect([written.length, told]).toEqual([2, 0]);
  await answer(1);
  expect([written.length, told]).toEqual([2, 1]);
});

const DAYS = ["Mon 21 Sep", "Tue 22 Sep", "Wed 23 Sep"] as const;

it.each(Array.from({ length: 40 }, (_, seed) => seed))(
  "sends each once, and says only what went, whatever comes between: seed %i",
  async (seed) => {
    const one = seeded(seed);
    let day = 0;
    let ids = 0;
    /** What should be so: the sendings that went, those the drawer was told of, and the one still unsaid, if any. */
    const went = new Set<number>();
    let heard = 0;
    let unsaid: { readonly id: number; readonly day: number } | null = null;
    /** What the next press goes under; `isMine` once this drawer's own press has sent it. */
    let now = { id: ids, first: null as number | null, more: null as number | null, isMine: false };
    const open = async () => {
      now = { id: unsaid?.id ?? ++ids, first: unsaid?.day ?? null, more: null, isMine: false };
      await ask();
    };
    const yes = async (does: (typeof how)[number]) => {
      how = [does];
      await answer(1);
      if (does === "refused") return;
      const isOld = now.first !== null && went.has(now.id) && !now.isMine;
      if (does !== "never" && !isOld) {
        went.add(now.id);
        now.isMine = true;
      }
      if (does !== "ok") {
        if (unsaid?.id !== now.id) unsaid = { id: now.id, day };
        return;
      }
      unsaid = null;
      if (isOld) now = { id: ++ids, first: null, more: now.first, isMine: false };
      else {
        heard += 1;
        await open();
      }
    };
    await open();
    for (let step = 0; step < 14; step += 1) {
      const does = one(["ok", "landed", "landed", "never", "refused", "no", "again", "tomorrow"] as const);
      if (does === "again") await open();
      else if (does === "tomorrow") {
        day = Math.min(day + 1, DAYS.length - 1);
        vi.setSystemTime(MONDAY + day * 24 * 60 * 60 * 1000);
        await open();
      } else if (does === "no") await answer(0);
      else await yes(does);
      if (answersNow().length === 0) await press(copy.send);
      const at = `step ${String(step)}, ${does}`;
      expect([written.length, new Set(written).size, told], at).toEqual([went.size, went.size, heard]);
      expect(said(), at).toContain(now.more === null ? copy.asked(1) : copy.askedMore(1));
      const isToday = now.more === day;
      if (now.more !== null) expect(said(), at).toContain(copy.already(isToday ? null : (DAYS[now.more] ?? "")));
    }
  },
);
