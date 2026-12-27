// The Test call drawer (apps/ops/src/call-kinds/TestKind.tsx) over a server that is made up, as is every caller, name and score.

import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import type { Kind, Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import type { TryRead } from "../../apps/ops/src/call-kinds/trying.ts";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { newKind } from "../../src/policy/call-kinds.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { alerts, buttonIn, top } from "./in-a-drawer.ts";
import { NOT_TRIED } from "./kind-not-tried.ts";
import { WHOAMI } from "./ops-call-fixtures.ts";

const { test: copy } = callKinds;
const NEHA = "neha.kapoor@maneman.test";
const SET = { by: NEHA, at: "2026-12-20T10:00:00.000Z" };
const LIVE = {
  ...newKind("growth"),
  brief: "Ask.",
  opening_en: "Hello.",
  opening_hi: "नमस्ते।",
  voice: "asha" as const,
};
const KIND: Kind = {
  ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
  ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent: null },
  revision: "11111111-1111-4111-8111-000000000001",
  live: { version: 1, shape: LIVE, set: SET, approved: SET },
  draft: { version: 2, shape: { ...LIVE, brief: "Ask once." }, set: SET, approved: null },
};
type Caller = Tries["callers"][number];
const caller = (id: string, is: Caller["is"], now: number | null, next: number | null): Caller => ({
  ...{ id, name: `Caller ${id}`, part: `You are ${id}.\nSay little.`, goes_well: "", is, why: null, broken: [] },
  now: now === null ? null : { id: `${id}-now`, score: now },
  next: next === null ? null : { id: `${id}-next`, score: next },
});
const TRIES: Tries = {
  ...{ ...NOT_TRIED, stands: "worse", averages: { now: 78, next: 79 }, phones: [NEHA] },
  callers: [caller("a", "better", 75, 88), caller("b", "worse", 80, 70), caller("c", "not_rung", 75, null)],
};

let kind: Kind;
let tries: Tries;
/** What the ring is answered, and where the one rung stands from then on. */
let ringing: () => Response;
let state: TryRead["state"] | "no such call";
let rung: { id: string; caller: string; to: string; language: string }[];
/** How often one that rings was asked after. */
let asked = 0;
let root: Root;
const nothing = () => undefined;
/** The console's frame, whose head has the page's buttons. */
let frame: ComponentProps<typeof PageHead.Provider>["value"];
const refused = (status: number, code: string) => Response.json({ error: { code, request_id: "r-1" } }, { status });
const read = (id: string): TryRead | null =>
  state === "no such call"
    ? null
    : {
        ...{ id, caller: "c", staff: NEHA, language: "hi", state, placed_at: SET.at, seconds: 130, note: null },
        ...{ score: state === "scored" ? 90 : null, words: "newest", broken: [], found: [] },
        lines: [{ question: "Was it asked?", answer: "partly", why: "It gave no time." }],
        turns: [{ who: "person", said: "Haan, bolo." }],
      };
beforeEach(() => {
  openDialogsAsJsdomCan();
  forgetKept();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: new Date("2026-12-20T10:00:00.000Z") });
  [kind, tries, state, rung] = [KIND, TRIES, "calling", []];
  ringing = () => Response.json({ state: "calling" }, { status: 201 });
  const api: Parameters<typeof contractChecked>[1] = (url, init) => {
    const { pathname, searchParams } = new URL(url, "https://ops.maneman.test");
    if (pathname === "/api/whoami") return Response.json({ ...WHOAMI, signed_in_as: NEHA });
    if (pathname.endsWith("/tries") && init.method === "POST") {
      rung.push(JSON.parse(typeof init.body === "string" ? init.body : "{}") as (typeof rung)[number]);
      return ringing();
    }
    const named = searchParams.get("try");
    if (named !== null) asked += 1;
    if (pathname.endsWith("/tries")) return Response.json({ ...tries, latest: named === null ? null : read(named) });
    return Response.json({ kind });
  };
  vi.stubGlobal("fetch", contractChecked("ops", api));
  frame = {
    ...{ setSub: nothing, setOver: nothing, setRecord: nothing, setHeading: nothing, setRecordHead: nothing },
    ...{ actions: document.body.appendChild(document.createElement("div")), aside: null },
  };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const passes = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const open = async () => {
  act(() => {
    root.render(
      createElement(PageHead.Provider, { value: frame }, createElement(KindScreen, { kindId: "demo_booking" })),
    );
  });
  await passes(200);
};
const pressed = async (name: string) => {
  const button = buttonIn(top(), name);
  if (button === undefined) throw new Error(`no button called ${name}`);
  act(() => {
    (button as HTMLElement).click();
  });
  await passes(200);
};

it("rings the first not rung on the reader's own phone, and shows its score as soon as it is over", async () => {
  await open();
  await pressed(copy.button);
  expect(top().textContent).toContain("You are c.");
  await pressed(copy.now);
  expect(rung).toMatchObject([{ caller: "c", to: NEHA, language: "hi" }]);
  expect(top().textContent).toContain(copy.calling(null));
  await passes(3200);
  expect(top().textContent).toContain(copy.calling(null));
  const panel = top();
  state = "scored";
  await passes(3200);
  expect(top(), "one panel, which would slide in again if it were another").toBe(panel);
  expect(top().textContent).toContain(copy.of(75));
  expect(top().textContent.replaceAll("\u00a0", " ")).toContain("Your phone, 2 min 10 sec. You played: Caller c");
  await pressed(copy.again);
  expect(top()).toBe(panel);
  expect(buttonIn(top(), copy.now)).toBeDefined();
});

it("may be closed as it rings by its cross, with no Cancel to read as the call's, and asks nothing more", async () => {
  await open();
  await pressed(copy.button);
  expect(buttonIn(top(), DISMISS.cancel)).toBeDefined();
  await pressed(copy.now);
  expect(buttonIn(top(), DISMISS.cancel)).toBeUndefined();
  await pressed(CLOSE);
  await passes(500);
  expect(document.querySelector("dialog")).toBeNull();
  const before = asked;
  await passes(30_000);
  expect([asked, rung.length]).toEqual([before, 1]);
});

it("never rings again where the answer is lost: it goes on with the one that rang, or says none did", async () => {
  ringing = () => refused(500, "internal_error");
  await open();
  await pressed(copy.button);
  await pressed(copy.now);
  await passes(3200);
  state = "nobody";
  await passes(3200);
  expect(alerts()).toEqual([copy.came.nobody]);
  state = "no such call";
  await pressed(copy.now);
  await passes(10_000);
  expect(alerts()).toEqual([copy.came.not_placed]);
  expect(rung).toHaveLength(2);
});

it("gives up asking after ten minutes, and says where the score will be", async () => {
  await open();
  await pressed(copy.button);
  await pressed(copy.now);
  await passes(10 * 60_000 + 4000);
  expect(alerts()).toEqual([copy.came.later]);
});

it.each([
  [409, "in_progress", "Your phone is on a test call. Ring again when it ends."],
  [503, "unavailable", "Calls aren’t switched on yet."],
])("says why where it is refused, %d %s", async (status, code, words) => {
  ringing = () => refused(status, code);
  await open();
  await pressed(copy.button);
  await pressed(copy.now);
  expect(alerts()).toEqual([words]);
});

it("has no way to ring outside the hours, whether as it opens or by the time it is pressed", async () => {
  const closed = { ...TRIES, hours: { opens: 600, closes: 1140, rings: "tomorrow" as const } };
  ringing = () => {
    tries = closed;
    return refused(409, "window_closed");
  };
  await open();
  await pressed(copy.button);
  await pressed(copy.now);
  expect(alerts()).toEqual([copy.hours(600, 1140, "tomorrow")]);
  expect(copy.hours(600, 1140, "tomorrow").replaceAll("\u00a0", " ")).toBe(
    "Calls go out from 10 am to 7 pm. Ring tomorrow from 10 am.",
  );
  expect(buttonIn(top(), copy.now)).toBeUndefined();
});

it("reads the kind again where it changed, and rings the words as they are at the next press", async () => {
  const changed = "22222222-2222-4222-8222-000000000002";
  ringing = () => {
    kind = { ...KIND, revision: changed };
    ringing = () => Response.json({ state: "calling" }, { status: 201 });
    return refused(409, "superseded");
  };
  await open();
  await pressed(copy.button);
  await pressed(copy.now);
  expect(alerts()).toEqual([copy.came.changed]);
  await pressed(copy.now);
  expect(rung[1]).toMatchObject({ revision: changed });
});

it("asks whom to ring where the reader has no phone here, and rings nobody until they choose", async () => {
  tries = { ...TRIES, phones: ["arjun.rao@maneman.test"] };
  await open();
  await pressed(copy.button);
  await pressed(copy.now);
  expect(top().textContent).toContain(copy.toChoose);
  expect(rung).toEqual([]);
});

const unwritten: Kind = { ...KIND, draft: { version: 2, shape: { ...LIVE, brief: "" }, set: SET, approved: null } };
it.each([
  ["its words are not written", unwritten, TRIES, copy.missingOne(callKinds.toDo.brief)],
  ["nobody on the team has a phone", KIND, { ...TRIES, phones: [] }, copy.noPhones],
  ["it has no callers", KIND, { ...TRIES, callers: [] }, copy.noCallers],
])("says why there is no way to ring where %s", async (_, itsKind, itsTries, words) => {
  [kind, tries] = [itsKind, itsTries];
  await open();
  await pressed(copy.button);
  expect(top().textContent).toContain(words);
  expect(buttonIn(top(), copy.now)).toBeUndefined();
  expect(buttonIn(top(), DISMISS.cancel)).toBeDefined();
});
