// How the tries of a draft are told to whoever approves it (apps/ops/src/call-kinds/ApproveTries.tsx), and what they make
// of the approval (ApproveKind.tsx). Every caller and score is made up; the example is the approved table's.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApproveKind } from "../../apps/ops/src/call-kinds/ApproveKind.tsx";
import { ApproveTries } from "../../apps/ops/src/call-kinds/ApproveTries.tsx";
import type { Kind, Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { DISMISS, states } from "../../packages/ui/words.ts";
import { newKind } from "../../src/policy/call-kinds.ts";
import { countedIn } from "../../src/policy/call-tries.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { alerts, buttonIn, press, settle, top } from "./in-a-drawer.ts";
import { NOT_TRIED } from "./kind-not-tried.ts";

type Caller = Tries["callers"][number];
const caller = (
  name: string,
  is: Caller["is"],
  now: number | null,
  next: number | null,
  more: Partial<Caller> = {},
) => ({
  ...{ id: name, name, part: "", goes_well: "", is, why: null, broken: [] },
  now: now === null ? null : { id: `${name} now`, score: now },
  next: next === null ? null : { id: `${name} next`, score: next },
  ...more,
});
const BUSY = caller("Busy, call later", "worse", 80, 70, {
  why: "It asked for a day after they said they were in a meeting.",
});
const HOME = caller("Has to ask at home", "same", 80, 80);
const PRICE = caller("Asks the price twice", "better", 75, 88);
const HINDI = caller("Speaks only Hindi", "not_rung", 75, null);

async function says(tries: Partial<Tries>): Promise<string[]> {
  const page = document.createElement("div");
  await act(async () => {
    createRoot(page).render(createElement(ApproveTries, { tries: { ...NOT_TRIED, ...tries } }));
    await Promise.resolve();
  });
  return [...page.querySelectorAll("p")].map((line) => line.textContent);
}

it("names the one that did worse before anything else, with no average", async () => {
  expect(await says({ callers: [BUSY, HOME, PRICE, HINDI], averages: { now: 78, next: 79 } })).toEqual([
    "Better in 1, worse in 1, same in 1. One not rung.",
    "Busy, call later: 70, was 80. It asked for a day after they said they were in a meeting.",
  ]);
});

it("gives the averages where none did worse", async () => {
  const callers = [
    HOME,
    PRICE,
    { ...HINDI, is: "better" as const, next: { id: "h", score: 88 } },
    { ...HOME, id: "x" },
  ];
  expect(await says({ callers, averages: { now: 78, next: 84 } })).toEqual([
    "Better in 2, same in 2.",
    "New 84, on calls now 78, over the four",
  ]);
});

it("names a rule broken with nothing to compare, and each that fell, the worst first", async () => {
  const broke = caller("Asks the price twice", "rung", null, 0, { broken: ["Say a price"] });
  expect(await says({ callers: [BUSY, broke] })).toEqual([
    "Worse in 1, 1 with nothing to compare.",
    "Asks the price twice: 0. Rule broken: Say a price.",
    "Busy, call later: 70, was 80. It asked for a day after they said they were in a meeting.",
  ]);
});

it("holds no score against one by another scorecard, nor orders them by it", async () => {
  const [one, other] = ["Asks the price twice", "Speaks only Hindi"].map((name, at) =>
    caller(name, "rung", at === 0 ? 50 : 100, 0, { broken: ["Say a price"] }),
  ) as [Caller, Caller];
  expect(await says({ callers: [one, other], alone: "scorecard" })).toEqual([
    "2 of 2 rung. The scorecard changed, so nothing to compare.",
    "Asks the price twice: 0. Rule broken: Say a price.",
    "Speaks only Hindi: 0. Rule broken: Say a price.",
  ]);
});

it("says why nothing is compared of a first version", async () => {
  const rung = [1, 2, 3].map((n) => caller(`Caller ${String(n)}`, "rung", null, 80));
  expect(await says({ callers: [...rung, HINDI], alone: "first" })).toEqual([
    "3 of 4 rung. The first version, so nothing to compare.",
  ]);
});

describe("an approval, by its test calls", () => {
  const { button, anyway, keep, endedSince, fell } = callKinds.approve;
  const SET = { by: "asha@team.test", at: "2026-12-20T11:02:00.000Z" };
  const LIVE = {
    ...newKind("growth"),
    opening_en: "Hello.",
    opening_hi: "नमस्ते।",
    brief: "Ask.",
    voice: "asha" as const,
  };
  const KIND: Kind = {
    ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
    ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent: null },
    revision: "11111111-1111-4111-8111-000000000001",
    live: { version: 1, shape: LIVE, set: SET, approved: SET },
    draft: { version: 2, shape: { ...LIVE, brief: "Ask once." }, set: SET, approved: null },
  };
  const GOOD: Tries = { ...NOT_TRIED, stands: "as_good", averages: { now: 75, next: 88 }, callers: [PRICE] };
  const WORSE: Tries = { ...NOT_TRIED, stands: "worse", callers: [BUSY] };

  /** The test calls as the server has them, and what answers the next read of them in its place. */
  let tries: Tries;
  let nextRead: (() => Promise<Response>) | null;
  let named: string[][];
  let root: Root;
  const [onApproved, onClose, onTest] = [vi.fn(), vi.fn(), vi.fn()];
  const refused = (status: number, code: string) => Response.json({ error: { code, request_id: "r-1" } }, { status });
  beforeEach(async () => {
    openDialogsAsJsdomCan();
    vi.clearAllMocks();
    [tries, nextRead, named] = [NOT_TRIED, null, []];
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", (url, init) => {
        if (url.endsWith("/tries")) {
          const answer = nextRead?.() ?? Response.json(tries);
          nextRead = null;
          return answer;
        }
        if (init.method !== "POST") return Response.json({ kind: KIND });
        const body = JSON.parse(typeof init.body === "string" ? init.body : "{}") as { tries: string[] };
        named.push(body.tries);
        const isRead = String(body.tries) === String(countedIn(tries.callers));
        return isRead
          ? Response.json({ kind: { ...KIND, live: KIND.draft, draft: null } })
          : refused(409, "superseded");
      }),
    );
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await Promise.resolve();
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });
  const open = async () => {
    const on = { onApproved, onClose, onTest, onKind: () => undefined, onGone: () => undefined };
    act(() => {
      root.render(createElement(ApproveKind, { kind: KIND, ...on }));
    });
    await settle();
  };
  const offered = () =>
    [callKinds.test.button, button, anyway, keep, DISMISS.cancel].filter((name) => buttonIn(top(), name) !== undefined);

  it("is Approve where none did worse, and names every test call that was read", async () => {
    tries = GOOD;
    await open();
    expect(offered()).toEqual([button, DISMISS.cancel]);
    await press(button);
    expect(named).toEqual([["Asks the price twice next", "Asks the price twice now"]]);
    expect(onApproved).toHaveBeenCalledOnce();
  });

  it("is Approve where nothing said is new, with no word of a test call", async () => {
    tries = {
      ...NOT_TRIED,
      stands: "nothing_said",
      alone: "nothing_new",
      callers: [{ ...HOME, is: "rung", next: null }],
    };
    await open();
    expect(offered()).toEqual([button, DISMISS.cancel]);
    const titles = [...top().querySelectorAll("h3")].map((each) => each.textContent);
    expect(titles).not.toContain(callKinds.approve.tries);
    expect(titles).not.toContain(callKinds.test.button);
  });

  it("keeps changing where one did worse, which is the way out, and is given anyway all the same", async () => {
    tries = WORSE;
    await open();
    expect(offered()).toEqual([anyway, keep]);
    await press(keep);
    expect([onClose.mock.calls.length, named]).toEqual([1, []]);
    await press(anyway);
    expect(onApproved).toHaveBeenCalledOnce();
  });

  it("is held where a test call ended as it was read, and shows it before the next press", async () => {
    await open();
    tries = WORSE;
    await press(anyway);
    expect(alerts()).toEqual([endedSince]);
    expect(onApproved).not.toHaveBeenCalled();
    expect(top().textContent).toContain(fell(BUSY.name, BUSY));
    await press(anyway);
    expect(alerts()).toEqual([]);
    expect(onApproved).toHaveBeenCalledOnce();
  });

  it("waits for its test calls, and offers no approval where they cannot be read", async () => {
    let arrive: (answer: Response) => void = () => undefined;
    nextRead = () =>
      new Promise((done) => {
        arrive = done;
      });
    await open();
    const panel = top();
    expect(offered()).toEqual([DISMISS.cancel]);
    arrive(refused(500, "internal_error"));
    await settle();
    expect(offered()).toEqual([DISMISS.cancel]);
    await press(states.retry);
    expect(top(), "one panel, which would slide in again if it were another").toBe(panel);
    expect(offered()).toEqual([callKinds.test.button, anyway, DISMISS.cancel]);
    await press(callKinds.test.button);
    expect(onTest).toHaveBeenCalledOnce();
  });

  it("offers no approval once refused until its test calls are read again", async () => {
    tries = GOOD;
    await open();
    tries = WORSE;
    nextRead = () => Promise.resolve(refused(500, "internal_error"));
    await press(button);
    expect(offered()).toEqual([DISMISS.cancel]);
    await press(states.retry);
    expect(offered()).toEqual([anyway, keep]);
  });
});
