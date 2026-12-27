// The page of a kind's callers (apps/ops/src/call-kinds/KindTries.tsx), both calls of one (BothCalls.tsx) and one added by
// hand (AddCaller.tsx), over a server that is made up, as is every caller, name and score.

import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import type { Kind, Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { newKind } from "../../src/policy/call-kinds.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { alerts, buttonIn, press, settle, top, type } from "./in-a-drawer.ts";
import { NOT_TRIED, triesFor } from "./kind-not-tried.ts";
import { WHOAMI } from "./ops-call-fixtures.ts";

const { tries: copy, test: ringing, approve } = callKinds;
const NEHA = "neha.kapoor@maneman.test";
const SET = { by: NEHA, at: "2026-12-20T10:00:00.000Z" };
/** Links go only where the reader may: to a kind's pages. */
const STAFF = { enforced: false, listed: true, roles: [], may_call: ["GET /api/call-kinds"] };
const LIVE = {
  ...{ ...newKind("growth"), brief: "Ask.", opening_en: "Hello.", opening_hi: "नमस्ते।" },
  voice: "asha" as const,
};
const DRAFT = { version: 2, shape: { ...LIVE, brief: "Ask once." }, set: SET, approved: null };
const KIND: Kind = {
  ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
  ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent: null },
  revision: "11111111-1111-4111-8111-000000000001",
  live: { version: 1, shape: LIVE, set: SET, approved: SET },
  draft: DRAFT,
};
type Caller = Tries["callers"][number];
const caller = (name: string, is: Caller["is"], now: number | null, next: number | null): Caller => ({
  ...{ id: name, name, part: `You are ${name}.`, goes_well: "", is, why: null, broken: [] },
  now: now === null ? null : { id: `${name} now`, score: now },
  next: next === null ? null : { id: `${name} next`, score: next },
});
const [PRICE, BUSY, HINDI] = [
  caller("Asks the price", "better", 75, 88),
  { ...caller("Busy", "worse", 80, 70), why: "It asked for a day." },
  caller("Speaks Hindi", "not_rung", 75, null),
];
const TRIES: Tries = {
  ...{ ...NOT_TRIED, stands: "worse", averages: { now: 78, next: 79 }, phones: [NEHA] },
  callers: [PRICE, BUSY, HINDI],
};
const LAST: NonNullable<Tries["latest"]> = {
  ...{ id: "t", caller: PRICE.id, staff: NEHA, language: "hi", state: "scored", placed_at: SET.at, seconds: 90 },
  ...{ voice: "asha", score: 88, words: "newest", broken: [], found: [], lines: [], turns: [] },
};

let kind: Kind;
let tries: Tries;
/** What an added caller is answered, once the server has it or not. */
let adding: (given: { name: string }) => Response;
/** What an approval is answered, once the server has it or not. */
let approving: (given: { revision: string }) => Response;
/** What a read of the kind waits for, where its answer is slow. */
let slow: Promise<void>;
let root: Root;
let opened = 0;
const nothing = () => undefined;
const refused = (status: number, code: string, fields?: string[]) =>
  Response.json({ error: { code, request_id: "r-1", fields } }, { status });
const keep = ({ name }: { name: string }) => {
  if (tries.callers.every((each) => each.name !== name))
    tries = { ...tries, callers: [...tries.callers, caller(name, "not_rung", null, null)] };
};

beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(SET.at), toFake: ["Date"] });
  forgetKept();
  [kind, tries, slow] = [KIND, TRIES, Promise.resolve()];
  adding = (given) => {
    keep(given);
    return new Response(null, { status: 204 });
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", async (url, init) => {
      const { pathname, searchParams } = new URL(url, "https://ops.maneman.test");
      if (pathname === "/api/whoami") return Response.json({ ...WHOAMI, signed_in_as: NEHA, staff: STAFF });
      if (pathname.endsWith("/callers"))
        return adding(JSON.parse(typeof init.body === "string" ? init.body : "{}") as { name: string });
      if (pathname.endsWith("/approve"))
        return approving(JSON.parse(typeof init.body === "string" ? init.body : "{}") as { revision: string });
      if (/\/(discard|go-back)$/.test(pathname)) {
        const { revision } = JSON.parse(typeof init.body === "string" ? init.body : "{}") as { revision: string };
        if (revision !== kind.revision) return refused(409, "superseded");
        kind = { ...kind, draft: null };
        return Response.json({ kind });
      }
      if (!pathname.endsWith("/tries")) {
        await slow;
        return Response.json({ kind });
      }
      const named = searchParams.get("try");
      if (named === null) return Response.json(triesFor(kind, tries));
      const turns = [{ who: "assistant" as const, said: `Said on ${named}.` }];
      return Response.json(triesFor(kind, { ...tries, latest: { ...LAST, id: named, turns } }));
    }),
  );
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
/** Opens the page anew, as the server has it now. */
const open = async (isTries = true) => {
  forgetKept();
  const frame: ComponentProps<typeof PageHead.Provider>["value"] = {
    ...{ setSub: nothing, setOver: nothing, setRecord: nothing, setHeading: nothing, setRecordHead: nothing },
    ...{ actions: document.body.appendChild(document.createElement("div")), aside: null },
  };
  act(() => {
    const screen = createElement(KindScreen, { key: (opened += 1), kindId: KIND.id, isTries });
    root.render(createElement(PageHead.Provider, { value: frame }, screen));
  });
  await settle();
};
const heads = () => [...document.querySelectorAll("thead th")].map((each) => each.textContent);
const names = () => [...document.querySelectorAll("tbody th")].map((each) => each.textContent);
/** The page's buttons there are, and which of them leads. */
const acts = () => {
  const there = [copy.next, approve.button].map((name) => buttonIn(document.body, name));
  return there.flatMap((each) => (each === undefined ? [] : [each.textContent]));
};
const looksOf = (name: string) => buttonIn(document.body, name)?.className;

it("has what holds the draft up first, then who else was rung, then who was not", async () => {
  const broke = { ...caller("Ends at once", "better", 60, 90), broken: ["Say a price"] };
  tries = { ...TRIES, callers: [HINDI, PRICE, caller("At home", "same", 80, 80), BUSY, broke] };
  await open();
  expect(names()).toEqual(["Busy", "Ends at once", "At home", "Asks the price", "Speaks Hindi"]);
  expect(document.querySelector("h2")?.textContent).toBe("Better in 2, worse in 1, same in 1, 1 not rung");
  expect(document.body.textContent).toContain("New 79, on calls now 78, over the four rung");
});

it.each([
  ["may only look", { mine: false }],
  ["finds it retired", { retired: SET }],
])("has every score and no act for whoever %s", async (_, more) => {
  kind = { ...KIND, ...more };
  await open();
  expect(document.querySelector("tbody tr")?.textContent).toContain("8070It asked for a day.");
  expect([acts(), buttonIn(document.body, copy.add), buttonIn(document.body, copy.ring("Busy", true))]).toEqual([
    [],
    undefined,
    undefined,
  ]);
  await press("Busy");
  expect([copy.again, copy.brief].map((name) => buttonIn(top(), name))).toEqual([undefined, undefined]);
});

it("rings the next, or whoever's row is pressed", async () => {
  await open();
  await press(copy.next);
  expect(top().textContent).toContain("You are Speaks Hindi.");
  await press(DISMISS.cancel);
  await press(copy.ring("Asks the price", true));
  expect(top().textContent).toContain("You are Asks the price.");
});

it("rings the next not tried by now, though the page was read before another was", async () => {
  tries = { ...TRIES, callers: [PRICE, HINDI, caller("In a hurry", "not_rung", 75, null)] };
  await open();
  tries = {
    ...tries,
    callers: [PRICE, caller("Speaks Hindi", "better", 75, 90), caller("In a hurry", "not_rung", 75, null)],
  };
  await press(copy.next);
  expect(top().textContent).toContain("You are In a hurry.");
});

it("has what Approve read, once it is closed", async () => {
  tries = { ...TRIES, stands: "as_good", callers: [PRICE, caller("Busy", "same", 80, 80)] };
  await open();
  tries = { ...TRIES, callers: [PRICE, BUSY] };
  await press(approve.button);
  await press(approve.keep);
  expect(document.querySelector("dialog")).toBeNull();
  expect(document.querySelector("h2")?.textContent).toBe("Better in 1, worse in 1");
  expect(names()).toEqual(["Busy", "Asks the price"]);
});

it("leads with Ring next while one is not rung, then with Approve, unless a caller holds it up", async () => {
  await open();
  expect(acts()).toEqual([copy.next, approve.button]);
  const second = looksOf(approve.button);
  expect(looksOf(copy.next)).not.toBe(second);
  tries = { ...TRIES, callers: [PRICE], stands: "as_good" };
  await open();
  expect(acts()).toEqual([approve.button]);
  expect(looksOf(approve.button)).not.toBe(second);
  expect(document.body.textContent, "the line has said it all").not.toContain("New 79");
  tries = { ...TRIES, callers: [BUSY] };
  await open();
  expect([acts(), looksOf(approve.button)]).toEqual([[approve.button], second]);
});

it("has one column and no Approve with no draft, and none of what calls go by for a first version", async () => {
  kind = { ...KIND, draft: null };
  tries = {
    ...TRIES,
    alone: "nothing_new",
    stands: "nothing_said",
    callers: [{ ...PRICE, is: "rung", next: null }, HINDI],
  };
  await open();
  expect(heads()).toEqual([copy.columns.caller, copy.columns.state, copy.columns.now, callKinds.columns.actions]);
  expect(acts()).toEqual([copy.next]);
  kind = { ...KIND, live: null };
  tries = { ...TRIES, alone: "first", stands: "nothing_to_compare", callers: [{ ...PRICE, is: "rung", now: null }] };
  await open();
  expect(heads()).toEqual([copy.columns.caller, copy.columns.state, copy.columns.next, callKinds.columns.actions]);
});

it("opens both calls of a caller, and offers the brief only where they hold the draft up", async () => {
  await open();
  await press("Busy");
  const text = top().textContent;
  for (const words of [
    "Worse. It asked for a day.",
    "On calls now, 80",
    "New, 70",
    "Said on Busy now.",
    "Said on Busy next.",
  ])
    expect(text).toContain(words);
  await press(copy.again);
  expect(top().textContent).toContain("You are Busy.");
  await press(DISMISS.cancel);
  await press("Busy");
  await press(copy.brief);
  expect(top().querySelector("textarea")?.value).toBe("Ask once.");
  await press(DISMISS.cancel);
  await press("Asks the price");
  expect(buttonIn(top(), copy.brief)).toBeUndefined();
});

const written = async (name: string) => {
  await press(copy.add);
  type(name);
  type("You are driving.", 1);
  type("It is quick.", 2);
};

it("adds a caller, who is on the page as its drawer closes", async () => {
  await open();
  await written("In a hurry");
  await press(copy.add);
  expect(document.querySelector("dialog")).toBeNull();
  await vi.waitFor(async () => {
    await settle();
    expect(names()).toContain("In a hurry");
  });
});

it("says a name is taken at its box, and loses nothing typed where the answer is lost", async () => {
  await open();
  await written("Busy");
  adding = () => refused(409, "name_taken");
  await press(copy.add);
  expect(top().querySelector("input")?.getAttribute("aria-invalid")).toBe("true");
  expect(top().textContent).toContain(copy.errors.name_taken);
  type("In a hurry");
  adding = (given) => {
    keep(given);
    return refused(500, "internal_error");
  };
  await press(copy.add);
  expect(alerts()).toEqual([copy.errors.unconfirmed]);
  expect(top().querySelector("input")?.value).toBe("In a hurry");
  adding = () => new Response(null, { status: 204 });
  await press(copy.add);
  expect(document.querySelector("dialog")).toBeNull();
});

/** A seeded run of numbers from 0 to 1, the same each time. */
function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}
/** What the page has of the scores, and of the kind: Approve is there only while it has a draft. */
const drawn = () => [
  ...[document.querySelector("h2"), document.querySelector("table")].map((each) => each?.textContent),
  ...acts(),
];

it("has the scores of the words it shows, whoever approved, changed or discarded them first", async () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const next = chance(seed);
    // The kind's own revision is the first.
    let turn = 1;
    const revised = () => `11111111-1111-4111-8111-${String((turn += 1)).padStart(12, "0")}`;
    const scores = (now: number, fresh: number | null) => {
      const is = fresh === null ? "not_rung" : fresh < now ? "worse" : "better";
      const stands = fresh === null ? "not_tested" : fresh < now ? "worse" : "as_good";
      const isAlone = kind.draft === null;
      const each = caller("Busy", isAlone ? "rung" : is, now, fresh);
      tries = { ...TRIES, averages: null, callers: [each], stands: isAlone ? "nothing_said" : stands };
      tries = { ...tries, alone: isAlone ? "nothing_new" : null };
    };
    const now = () => tries.callers[0]?.now?.score ?? 0;
    const approved = () => {
      if (kind.draft === null) return;
      kind = { ...kind, live: { ...kind.draft, approved: SET }, draft: null, revision: revised() };
      scores(tries.callers[0]?.next?.score ?? now(), null);
    };
    const others = {
      nothing: () => undefined,
      approve: approved,
      score: () => {
        if (kind.draft !== null) scores(now(), 1 + Math.floor(next() * 99));
      },
      change: () => {
        const draft = {
          ...DRAFT,
          version: (kind.live?.version ?? 0) + 1,
          shape: { ...LIVE, brief: `Ask ${String(turn)}.` },
        };
        kind = { ...kind, draft, revision: revised() };
        scores(now(), null);
      },
      discard: () => {
        kind = { ...kind, draft: null, revision: revised() };
        scores(now(), null);
      },
    };
    approving = ({ revision }) => {
      if (kind.draft === null || revision !== kind.revision) return refused(409, "superseded");
      approved();
      return next() < 0.5 ? refused(500, "internal_error") : Response.json({ kind });
    };
    kind = KIND;
    scores(80, 70);
    for (let step = 1; step <= 6; step += 1) {
      await open();
      const act = next() < 0.7 && kind.draft !== null ? "approve" : "ring";
      if (act === "approve") await press(approve.button);
      const first = (Object.keys(others) as (keyof typeof others)[])[Math.floor(next() * 5)] ?? "nothing";
      others[first]();
      if (act === "approve") {
        const go = [approve.anyway, approve.button].find((name) => buttonIn(top(), name) !== undefined);
        if (go !== undefined) await press(go);
      } else if (buttonIn(document.body, copy.next) !== undefined) await press(copy.next);
      else continue;
      const out = [approve.keep, DISMISS.cancel].find((name) => buttonIn(document.body, name) !== undefined);
      if (out !== undefined) await press(out);
      expect(document.querySelector("dialog"), [seed, step, act, first].join(" ")).toBeNull();
      const was = drawn();
      await open();
      expect([seed, step, act, first, ...was]).toEqual([seed, step, act, first, ...drawn()]);
    }
  }
});

it.each([
  ["discards", callKinds.discard.button, callKinds.discard.button],
  ["goes back over", callKinds.history.useLabel(callKinds.history.by("Neha Kapoor", "20 Dec")), callKinds.history.yes],
])("never %s what somebody changed while it was asked", async (_, asks, yes) => {
  kind = { ...KIND, history: [2, 1].map((version) => ({ version, approved: SET, changes: [] })) };
  await open(false);
  await press(approve.button);
  const draft = { ...DRAFT, shape: { ...LIVE, brief: "Ask twice." } };
  kind = { ...kind, draft, revision: "11111111-1111-4111-8111-000000000002" };
  let come = nothing as () => void;
  slow = new Promise((resolve) => (come = resolve));
  await press(approve.keep);
  if (buttonIn(document.body, asks) === undefined) await press(callKinds.more);
  await press(asks);
  come();
  await settle();
  // The page has it by now, under the sheet.
  expect(document.body.textContent).toContain("twice.");
  await press(yes);
  expect(kind.draft).toEqual(draft);
  expect(alerts()[0]).toContain(callKinds.first.lookAgain);
});

it("closes, and says who retired the kind, where that came first", async () => {
  await open();
  await written("In a hurry");
  adding = () => {
    kind = { ...KIND, retired: { by: "arjun.rao@maneman.test", at: SET.at } };
    return refused(409, "superseded");
  };
  await press(copy.add);
  expect(document.querySelector("dialog")).toBeNull();
  expect(alerts()).toEqual([callKinds.first.retired("Arjun Rao")]);
});

it("has the way to the page in the latest test call, and in a test call no caller can play", async () => {
  tries = { ...TRIES, latest: LAST };
  await open(false);
  const linkOf = (words: string) => [...document.querySelectorAll("a")].find((each) => each.textContent === words);
  expect(linkOf("Tried with 2 of 3 callers, worse in 1")?.getAttribute("href")).toBe(
    "/settings/kinds-of-call/demo_booking/tries",
  );
  tries = { ...NOT_TRIED, phones: [NEHA] };
  await open(false);
  await press(ringing.button);
  expect(top().textContent).toContain(ringing.noCallers);
  expect(linkOf(copy.add)?.getAttribute("href")).toBe("/settings/kinds-of-call/demo_booking/tries");
});
