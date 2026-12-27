// A kind of call, its scores and what is open over them, kept in step (apps/ops/src/call-kinds/KindActions.tsx,
// KindScreen.tsx): what a person opened is what their press acts on, and scores stand only beside the words they are of.
// The server here is made up, as is every person, name and score: a draft that says "Ask 7." scores 7.

import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import type { Kind, Shape, Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { newKind } from "../../src/policy/call-kinds.ts";
import { countedIn } from "../../src/policy/call-tries.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { alerts, buttonIn, press, settle, top, type } from "./in-a-drawer.ts";
import { NOT_TRIED, triesFor } from "./kind-not-tried.ts";
import { WHOAMI } from "./ops-call-fixtures.ts";

const { tries: copy, approve, discard, retire, history, test: ringing, first } = callKinds;
const [NEHA, ARJUN] = ["neha.kapoor@maneman.test", "arjun.rao@maneman.test"];
const AT = "2026-12-20T10:00:00.000Z";
const [MINE, THEIRS] = [NEHA, ARJUN].map((by) => ({ by, at: AT })) as [Did, Did];
interface Did {
  by: string;
  at: string;
}
const STAFF = { enforced: false, listed: true, roles: [], may_call: ["GET /api/call-kinds"] };
const BASE: Shape = { ...newKind("growth"), opening_en: "Hello.", opening_hi: "नमस्ते।", voice: "asha" };
const saying = (nth: number, team: Shape["team"] = "growth"): Shape => ({
  ...BASE,
  team,
  brief: `Ask ${String(nth)}.`,
});
/** What a version says, by its number: its score too. */
const nthOf = (version: { shape: Shape } | null): number | null =>
  version === null ? null : Number(/\d+/.exec(version.shape.brief)?.[0]);

let kind: Kind;
/** The last number a version was given, and how many calls were scored, each of which counts in place of the last. */
let [nth, scored] = [0, 0];
let revisions = 0;
const revised = () => `11111111-1111-4111-8111-${String((revisions += 1)).padStart(12, "0")}`;
let sent: string[];
/** What was taken away or put on calls by a press of the page's. */
let taken: (number | null)[];
/** Reads whose answer is held back: each is answered as things stand once let go. */
let held: { readonly act: string; readonly go: () => void }[];
let isSlow: boolean;
let isLost: (path: string) => boolean;
let root: Root;
let opened = 0;
/** How many kinds there were: each run has its own, as the console remembers one whose answer was lost. */
let begun = 0;

const drafts = (): void => {
  nth += 1;
  const version = (kind.live?.version ?? 0) + 1;
  kind = { ...kind, draft: { version, shape: saying(nth), set: THEIRS, approved: null }, revision: revised() };
};
const others = {
  edited: drafts,
  approved: () => {
    if (kind.draft !== null)
      kind = { ...kind, live: { ...kind.draft, approved: THEIRS }, draft: null, revision: revised() };
  },
  discarded: () => {
    if (kind.draft !== null) kind = { ...kind, draft: null, revision: revised() };
  },
  retired: () => {
    if (kind.retired === null) kind = { ...kind, retired: THEIRS };
  },
  moved: () => {
    nth += 1;
    const live = { version: 9, shape: saying(nth, "care"), set: THEIRS, approved: THEIRS };
    kind = { ...kind, team: "care", mine: false, live, draft: null, revision: revised() };
  },
  scored: () => {
    scored += 1;
  },
};
type Change = keyof typeof others;

/** One caller, whose call on a version scores that version's number; `latest` is the last on the newest. */
function triesNow(): Tries {
  const [now, next] = [nthOf(kind.live), nthOf(kind.draft)];
  const id = (side: string, score: number | null) =>
    score === null ? null : { id: `${side}-${String(score)}-${String(scored)}`, score };
  const latest: Tries["latest"] = {
    ...{ id: "t", caller: "Busy", staff: NEHA, language: "hi", state: "scored", placed_at: AT, seconds: 90 },
    ...{ voice: "asha", score: next ?? now, words: "newest", broken: [], found: [], lines: [], turns: [] },
  };
  const each = {
    ...{ id: "Busy", name: "Busy", part: "You are busy.", goes_well: "", why: null, broken: [] },
    ...{ is: next === null ? ("rung" as const) : ("worse" as const), now: id("now", now), next: id("next", next) },
  };
  const stands = next === null ? "nothing_said" : "worse";
  const alone = next === null ? "nothing_new" : null;
  return triesFor(kind, { ...NOT_TRIED, stands, alone, callers: [each], phones: [NEHA], latest });
}

const refused = (status: number, code: string) => Response.json({ error: { code, request_id: "r-1" } }, { status });
/** What the server makes of a write, as src/routes/ops/call-kinds.updates.ts and call-kinds.tries.ts have it. */
function writes(
  act: string,
  given: { revision?: string; brief?: string; tries?: string[]; version?: number },
): Response {
  if (!kind.mine) return refused(403, "not_permitted");
  if (kind.retired !== null) return refused(409, /tries|retire/.test(act) ? "superseded" : "not_changeable");
  if (given.revision !== undefined && given.revision !== kind.revision) return refused(409, "superseded");
  const was = nthOf(kind.draft);
  switch (act) {
    case "tries":
      return Response.json({ state: "not_placed" }, { status: 201 });
    case "retire":
      kind = { ...kind, retired: MINE };
      return Response.json({ kind });
    case "approve":
      if (String(given.tries) !== String(countedIn(triesNow().callers))) return refused(409, "superseded");
      if (kind.draft === null) return refused(409, "superseded");
      taken.push(was);
      kind = { ...kind, live: { ...kind.draft, approved: MINE }, draft: null, revision: revised() };
      return Response.json({ kind });
    case "discard":
      taken.push(was);
      kind = { ...kind, draft: null, revision: revised() };
      return Response.json({ kind });
    default: {
      if (act === "go-back" && was !== null) taken.push(was);
      const { version = 1 } = kind.live ?? {};
      nth += 1;
      const shape = { ...saying(nth), ...(given.brief === undefined ? {} : { brief: given.brief }) };
      kind = { ...kind, draft: { version: version + 1, shape, set: MINE, approved: null }, revision: revised() };
      return Response.json({ kind });
    }
  }
}

beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(AT), toFake: ["Date"] });
  begin();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", async (url, init) => {
      const { pathname, searchParams } = new URL(url, "https://ops.maneman.test");
      if (pathname === "/api/whoami") return Response.json({ ...WHOAMI, signed_in_as: NEHA, staff: STAFF });
      const act = pathname.split("/").slice(4).join("/");
      if ((init.method ?? "GET") !== "GET") {
        sent.push(act);
        const body = typeof init.body === "string" ? init.body : "{}";
        const answer = writes(act, JSON.parse(body) as Parameters<typeof writes>[1]);
        return isLost(act) ? refused(500, "internal_error") : answer;
      }
      if (isSlow) await new Promise<void>((go) => held.push({ act, go }));
      if (isLost(`read ${act}`)) return refused(500, "internal_error");
      if (act !== "tries") return Response.json({ kind });
      const named = searchParams.get("try");
      const tries = triesNow();
      return Response.json(
        named === null || tries.latest === null ? tries : { ...tries, latest: { ...tries.latest, id: named } },
      );
    }),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A kind on calls that says "Ask 1.", with a draft that says "Ask 2." */
function begin(): void {
  [nth, scored, revisions, sent, taken, held, isSlow, isLost] = [2, 0, 0, [], [], [], false, () => false];
  begun += 1;
  kind = {
    ...{
      id: `demo_booking_${String(begun)}`,
      name: "Demo booking",
      team: "growth",
      mine: true,
      retired: null,
      keeps: false,
    },
    ...{ used_by: [], held_by: [], files: [], too_long: null, agent: null, revision: revised() },
    history: [2, 1].map((version) => ({ version, approved: MINE, changes: [] })),
    live: { version: 1, shape: saying(1), set: MINE, approved: MINE },
    draft: { version: 2, shape: saying(2), set: MINE, approved: null },
  };
}
const nothing = () => undefined;
/** Opens a page anew, as the server has it now. */
const open = async (isTries: boolean) => {
  if (opened > 0)
    act(() => {
      root.unmount();
    });
  document.body.replaceChildren();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  forgetKept();
  const frame: ComponentProps<typeof PageHead.Provider>["value"] = {
    ...{ setSub: nothing, setOver: nothing, setRecord: nothing, setHeading: nothing, setRecordHead: nothing },
    ...{ actions: document.body.appendChild(document.createElement("div")), aside: null },
  };
  act(() => {
    const screen = createElement(KindScreen, { key: (opened += 1), kindId: kind.id, isTries });
    root.render(createElement(PageHead.Provider, { value: frame }, screen));
  });
  await settle();
};
const letGo = async (at = 0) => {
  const [read] = held.splice(at, 1);
  read?.go();
  await settle();
};
/** Opens the page with a read of the kind on its way, as a drawer closed just before leaves one. */
const openReading = async (isTries: boolean) => {
  await open(isTries);
  await press(approve.button);
  isSlow = true;
  await press(approve.keep);
  isSlow = false;
  // The scores' own is done: what opens next reads them afresh.
  await letGo(held.findIndex(({ act: of }) => of === "tries"));
  expect(held.map(({ act: of }) => of)).toEqual([""]);
};
const landAll = async () => {
  isSlow = false;
  while (held.length > 0) await letGo();
  await settle();
};
const dialog = () => document.querySelector("dialog");
const wayOut = async () => {
  const out = [approve.keep, DISMISS.cancel, history.no, retire.no, discard.no(1), CLOSE].find(
    (name) => buttonIn(top(), name) !== undefined,
  );
  if (out !== undefined) await press(out);
  // What was typed is asked about first.
  if (buttonIn(top(), "Leave") !== undefined) await press("Leave");
};

const USE_AGAIN = history.useLabel(history.by("Neha Kapoor", "20 Dec"));
const BRIEF = callKinds.changeLabel(callKinds.texts.brief);
/** Each thing that opens: on which page, how, and the press that sends it. */
const OPENS = {
  discard: { on: "kind", ask: [callKinds.more, discard.button], yes: [discard.button] },
  back: { on: "kind", ask: [USE_AGAIN], yes: [history.yes] },
  retire: { on: "kind", ask: [callKinds.more, retire.button], yes: [retire.button] },
  approve: { on: "kind", ask: [approve.button], yes: [approve.anyway] },
  brief: { on: "kind", ask: [BRIEF], yes: [callKinds.save] },
  test: { on: "tries", ask: [copy.ring("Busy", true)], yes: [ringing.now] },
  heard: { on: "tries", ask: ["Busy"], yes: [copy.again] },
} as const satisfies Record<string, { on: "kind" | "tries"; ask: readonly string[]; yes: readonly string[] }>;
type Opens = keyof typeof OPENS;
const ask = async (what: Opens) => {
  for (const name of OPENS[what].ask) await press(name);
  if (what === "brief") type("Ask 90.");
};

const WHO = "Arjun Rao";
const by = {
  approved: first.approved(WHO),
  discarded: first.discarded,
  edited: `${WHO} changed the brief first`,
  retired: first.retired(WHO),
  moved: first.team(callKinds.teams.care),
};
/** What each says once pressed, by what came first; `stays` before it where it is open still, and "done" where it was done. */
const TABLE: Readonly<Record<Exclude<Opens, "heard">, Readonly<Record<Change, string>>>> = {
  discard: { ...by, discarded: "done", scored: "done" },
  back: { ...by, scored: "done" },
  retire: { approved: "done", discarded: "done", edited: "done", retired: "done", moved: by.moved, scored: "done" },
  approve: { ...by, edited: `stays ${WHO} changed the brief`, scored: `stays ${approve.endedSince}` },
  brief: {
    ...{ approved: `stays ${by.approved}`, discarded: `stays ${by.discarded}`, edited: `stays ${by.edited}` },
    ...{ retired: `stays ${by.retired}`, moved: `stays ${by.moved}`, scored: "done" },
  },
  test: {
    ...{ approved: `stays ${ringing.came.changed}`, discarded: `stays ${ringing.came.changed}` },
    ...{ edited: `stays ${ringing.came.changed}`, retired: by.retired, moved: by.moved },
    // It was rung, and the provider here never puts one through.
    scored: `stays ${ringing.came.not_placed}`,
  },
};
const cells = Object.entries(TABLE).flatMap(([what, row]) =>
  Object.entries(row).flatMap(([change, says]) =>
    (["while it is open", "never"] as const).map((lands) => [what, change, lands, says] as const),
  ),
) as (readonly [Exclude<Opens, "heard">, Change, "while it is open" | "never", string])[];

it.each(cells)("%s, with the kind %s under it and the page read again %s: %s", async (what, change, lands, says) => {
  await (lands === "never" ? open : openReading)(OPENS[what].on === "tries");
  await ask(what);
  others[change]();
  const [was, left] = [kind.draft, kind];
  await landAll();
  await press(OPENS[what].yes[0]);
  const isOpen = dialog() !== null;
  const told = alerts().join(" ");
  if (says === "done") {
    expect([isOpen, told]).toEqual([false, ""]);
  } else {
    expect([isOpen, told]).toEqual([says.startsWith("stays "), expect.stringContaining(says.replace("stays ", ""))]);
    // Nothing of theirs is gone, and nothing was done to it.
    expect([kind.draft, kind.revision, kind.retired]).toEqual([was, left.revision, left.retired]);
  }
  if (isOpen) await wayOut();
  expect(dialog()).toBeNull();
});

it.each(Object.keys(others) as Change[])("both calls of a caller stay as they were opened: %s", async (change) => {
  await openReading(true);
  await ask("heard");
  const was = top().textContent;
  others[change]();
  await landAll();
  expect(top().textContent).toBe(was);
  await press(copy.brief);
  type("Ask 90.");
  await press(callKinds.save);
  if (change === "scored") expect(dialog()).toBeNull();
  else expect(alerts().join(" ")).toContain(by[change]);
});

it("tells what came first as Approve opens, before any score of it is shown", async () => {
  await open(false);
  others.edited();
  await press(approve.button);
  expect(alerts()[0]).toContain(`${WHO} changed the brief`);
  expect(top().textContent).toContain("Busy: 3, was 1.");
  await press(approve.anyway);
  expect([dialog(), taken]).toEqual([null, [3]]);
  begin();
  await open(false);
  others.retired();
  await press(approve.button);
  expect([dialog(), alerts()]).toEqual([null, [by.retired]]);
});

it("says so where the kind can't be read after a refusal, and never to ring it as it is", async () => {
  await open(true);
  await ask("test");
  others.edited();
  isLost = (path) => path === "read ";
  await press(ringing.now);
  expect(alerts()).toEqual([callKinds.test.errors(null).unknown]);
  isLost = () => false;
  await press(ringing.now);
  expect(alerts()).toEqual([ringing.came.changed]);
});

it("says the scores could not be loaded where they stay apart from the kind, and loads both when asked", async () => {
  await openReading(true);
  await ask("heard");
  await press(copy.brief);
  type("Ask 90.");
  others.edited();
  isLost = (path) => path === "read tries";
  await landAll();
  expect(document.querySelector("table")).toBeNull();
  // What is being written over the page is kept, whatever becomes of the scores behind it.
  expect(top().querySelector("textarea")).toHaveProperty("value", "Ask 90.");
  await wayOut();
  isLost = () => false;
  await press("Try again");
  expect(document.querySelector("table")?.textContent).toContain("3");
});

/** The draft as it was read, put on calls by the reader: in another tab, or by a press whose answer is lost. */
const approvesOwn = () => {
  if (kind.draft !== null)
    kind = { ...kind, live: { ...kind.draft, approved: MINE }, draft: null, revision: revised() };
};

it.each([
  ["one's own approval, its answer lost", () => undefined],
  ["a colleague's approval", others.approved],
])(
  "does nothing to what is open by then where Try again in Approve is answered once it closed: %s",
  async (_, first) => {
    await open(false);
    await ask("approve");
    first();
    isLost = () => true;
    await press(approve.anyway);
    isLost = () => false;
    isSlow = true;
    await press("Try again");
    await wayOut();
    isSlow = false;
    await ask("brief");
    await landAll();
    expect(top().querySelector("textarea")).toHaveProperty("value", "Ask 90.");
    expect(alerts()).toEqual([]);
  },
);

it("tells one's own approval as done: made in another tab, or found by Try again", async () => {
  forgetSaid();
  hearSaid();
  await open(false);
  approvesOwn();
  await press(approve.button);
  expect([dialog(), alerts()]).toEqual([null, []]);
  expect(saidNow()?.words).toBe(approve.done);
  forgetSaid();
  hearSaid();
  begin();
  await open(false);
  await ask("approve");
  isLost = () => true;
  await press(approve.anyway);
  isLost = () => false;
  await press("Try again");
  await vi.waitFor(() => {
    expect(dialog()).toBeNull();
  });
  expect(alerts()).toEqual([]);
  expect(saidNow()?.words).toBe(approve.done);
});

/** A seeded run of numbers from 0 to 1, the same each time. */
function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}
/** What the page has of the kind and its scores, by the numbers they say; `words` on the kind's own page alone. */
const drawn = () => ({
  words: /Ask (\d+)\./.exec(document.body.firstElementChild?.textContent ?? "")?.[1],
  // A reading that failed has a number of its own there, which is no score.
  score: /^\d+$/.exec(document.querySelector("section[aria-labelledby=test] p span")?.textContent ?? "")?.[0],
  callers: [...document.querySelectorAll("tbody tr td")].map((each) => each.textContent).join(" "),
  mayApprove: buttonIn(document.body, approve.button) !== undefined,
});

it("reads a page's words and score as they are drawn", async () => {
  await open(false);
  expect(drawn()).toMatchObject({ words: "2", score: "2", mayApprove: true });
});

/** Seeds in parts, each well inside a test's time. */
const PARTS = Array.from({ length: 20 }, (_, part) => part * 2 + 1);
it.each(PARTS)(
  "keeps every press to what was read, and every score to its words, in any order: from seed %i",
  async (from) => {
    for (let seed = from; seed < from + 2; seed += 1) {
      const next = chance(seed * 7919);
      const oneOf = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
      begin();
      const isTries = next() < 0.4;
      await open(isTries);
      const trace: string[] = [seed.toString()];
      /** The draft on screen as what is open was opened, and as its own drawer has it since. */
      let read: number | null = nthOf(kind.draft);
      /** What is typed and not sent: it goes by a press alone. */
      let typed: string | null = null;
      if (!isTries && next() < 0.6) {
        const change = oneOf(["edited", "approved", "discarded", "retired", null] as const);
        trace.push("opens approve", change ?? "its answer lost", "presses it, reads lost");
        await ask("approve");
        if (change !== null) others[change]();
        isLost = () => true;
        await press(approve.anyway);
      }
      for (let turn = 0; turn < 16; turn += 1) {
        const roll = next();
        isSlow = next() < 0.5;
        const isUnread = next() < 0.25;
        isLost = (path) => isUnread && path.startsWith("read");
        if (isUnread) trace.push("reads lost:");
        if (roll < 0.3) {
          const change = oneOf([
            ...(["edited", "edited", "edited", "approved", "approved"] as const),
            ...(["discarded", "scored", "scored", "retired", "moved"] as const),
          ]);
          trace.push(change);
          others[change]();
        } else if (roll < 0.5 && held.length > 0) {
          trace.push("lands");
          await letGo(Math.floor(next() * held.length));
        } else if (dialog() === null) {
          const some = (Object.keys(OPENS) as Opens[]).filter((each) => OPENS[each].on === "kind" || isTries);
          // Typed in while an answer is on its way, more often than not: what is lost there is lost for good.
          const what = held.length > 0 && next() < 0.6 ? "brief" : oneOf(some);
          const asks: readonly string[] = OPENS[what].ask;
          const [button = "", last = button] = asks;
          if (buttonIn(document.body, button) === undefined) continue;
          const words = drawn().words;
          await press(button);
          if (button !== last) {
            if (buttonIn(document.body, last) === undefined) {
              if (buttonIn(document.body, callKinds.more) !== undefined) await press(callKinds.more);
              continue;
            }
            await press(last);
          }
          trace.push(`opens ${what}`);
          read = words === undefined ? null : Number(words);
          if (what === "brief" && dialog() !== null) type((typed = `Ask ${String(80 + turn)}.`));
        } else {
          const yes = Object.values(OPENS)
            .flatMap((each) => each.yes)
            .find((name) => buttonIn(top(), name) !== undefined);
          const inDrawer = [...top().textContent.matchAll(/(\d+)\./g)].map(([, each]) => Number(each));
          // Once asked again, what is open is as likely closed as anything, with its answer still on its way.
          const isAsked = trace.at(-1) === "tries again";
          if (!isAsked && buttonIn(top(), "Try again") !== undefined) {
            trace.push("tries again");
            await press("Try again");
          } else if (isAsked && next() < 0.7) {
            trace.push("closes");
            typed = null;
            await wayOut();
          } else if (next() < 0.7 && yes !== undefined) {
            const [before, lost] = [taken.length, next() < 0.2];
            trace.push(`presses ${yes}${lost ? ", its answer lost" : ""}`);
            isLost = (path) => (path.startsWith("read") ? isUnread : lost);
            typed = null;
            await press(yes);
            // What went, or went on calls, is a draft that was on screen: in Approve, else on the page it was opened from.
            if (taken.length > before && (yes === approve.anyway || !isTries))
              expect(yes === approve.anyway ? inDrawer : [read], trace.join(", ")).toContain(taken.at(-1));
          } else {
            trace.push("closes");
            typed = null;
            await wayOut();
          }
        }
        if (typed !== null) expect([top().querySelector("textarea")?.value, ...trace]).toEqual([typed, ...trace]);
        const { words, score } = drawn();
        // Retired, it shows what it last went by, and the last call may be the draft's.
        // Another team's has no buttons to tell it by.
        const isShut = buttonIn(document.body, callKinds.more) === undefined;
        const isRetired =
          buttonIn(document.body, callKinds.restore.button) !== undefined || (isShut && kind.retired !== null);
        if (isTries || isRetired || score === undefined || words === undefined) continue;
        expect([score, ...trace]).toEqual([words, ...trace]);
      }
      isLost = () => false;
      await landAll();
      for (let left = 0; left < 4 && dialog() !== null; left += 1) await wayOut();
      await landAll();
      expect(dialog(), trace.join(", ")).toBeNull();
      // A read of the page may have been given up as it closed; the press that asks again is what a person has.
      for (let left = 0; left < 3 && buttonIn(document.body, "Try again") !== undefined; left += 1)
        await press("Try again");
      expect(buttonIn(document.body, "Try again"), trace.join(", ")).toBeUndefined();
      // Approve and Test call read the page again as they close; nothing else does.
      if (/opens (approve|test), closes$/.test(trace.join(", "))) {
        const was = drawn();
        await open(isTries);
        if (kind.retired === null) expect([was, ...trace]).toEqual([drawn(), ...trace]);
      }
    }
  },
);
