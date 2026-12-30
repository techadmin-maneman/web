// Each hold of the SOS known by its key (apps/tech/src/lib/sos.ts, docs/decisions/0248-safety.md, item 4): what is said
// of one lost, late or handled since, what "I'm safe" is said of, and an API from before holds had keys.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { safety } from "../../apps/tech/src/content.ts";
import { Safety, UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { putAway, raiseSos, signedOutSos } from "../../apps/tech/src/lib/sos.ts";
import { keepUnsentSos, keptUnsentSos } from "../../apps/tech/src/store/unsent-sos.ts";
import { isFree } from "../../packages/web-kit/mid-act.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { FakeSos } from "./fake-sos.ts";

const START = Date.parse("2026-11-12T10:42:00.000Z");
const VISIT = "a1000000-0000-4000-8000-000000000001";
const OTHER = "a1000000-0000-4000-8000-000000000002";

let technicians = 0;
let technician: string;
let api: FakeSos;
let ids: number;
let page: HTMLDivElement;
let root: Root;
/** Each hold as it left, and the visit it named: let it reach the API, and its answer the phone. */
let left: { visit: string | null; reaches: () => void; answers: () => void; isLost: () => void }[];
/** "I'm safe" and the questions reach the API and are answered at once, but where these say. */
let safeWaits: PromiseWithResolvers<undefined> | null;
let answerOfSafeWaits: PromiseWithResolvers<undefined> | null;
let isAnswerOfSafeLost: boolean;
let isUnasked: boolean;
/** What a question was told is as the API stood when asked, though it waits on this. */
let answerOfAskedWaits: PromiseWithResolvers<undefined> | null;

const gone = () => Promise.reject(new TypeError("Failed to fetch"));
function fake(url: string, init: RequestInit | undefined): Promise<Response> {
  const path = new URL(url, "https://tech.test").pathname;
  if (path.endsWith("/safe")) {
    const reached = (safeWaits?.promise ?? Promise.resolve()).then(() => api.safe(init));
    const answered = answerOfSafeWaits?.promise;
    const said = reached.then((answer) => answered?.then(() => answer) ?? answer);
    return isAnswerOfSafeLost ? said.then(gone) : said;
  }
  if (path !== "/api/tech/sos") return Promise.resolve(notTheApi());
  if (init?.method !== "POST") {
    if (isUnasked) return gone();
    const told = api.asked(url);
    return (answerOfAskedWaits?.promise ?? Promise.resolve()).then(() => told);
  }
  const request = Promise.withResolvers<Response>();
  let answer: Response | null = null;
  const reaches = () => {
    answer = api.raised(init);
  };
  const answers = () => {
    if (answer === null) reaches();
    request.resolve(answer as unknown as Response);
  };
  left.push({
    visit: (JSON.parse(init.body as string) as { job_id: string | null }).job_id,
    reaches,
    answers,
    isLost: () => {
      request.reject(new TypeError("Failed to fetch"));
    },
  });
  return request.promise;
}

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const said = () => document.querySelector("dialog[open]")?.textContent ?? "";
const draw = (visit: string | null, by: string | null = technician) => {
  act(() => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(UnsentSos, { key: by ?? "out", technician: by }),
        visit === null ? null : createElement(Safety, { key: visit, jobId: visit }),
      ),
    );
  });
};
const shield = async () => {
  act(() => {
    page.querySelector<HTMLElement>(`button[aria-label="${safety.open}"]`)?.click();
  });
  await pass(700);
};
const shut = async () => {
  await pass(700);
  act(() => {
    document.querySelector<HTMLElement>(`dialog[open] button[aria-label="${safety.close}"]`)?.click();
  });
  act(() => {
    document.querySelector("dialog[open]")?.dispatchEvent(new Event("close"));
  });
  await pass(0);
};
/** Held on a visit, a second after whatever was before it. */
const hold = async (jobId = VISIT) => {
  await pass(1_000);
  act(() => {
    void raiseSos({ on: "visit", jobId });
  });
  await pass(100);
  const last = left.at(-1);
  if (last === undefined) throw new Error("It never left");
  return last;
};
const then = async (what: () => void) => {
  act(what);
  await pass(100);
};
/** Ops are asked, as they are each time the signal is back. */
const read = async () => {
  await then(() => window.dispatchEvent(new Event("online")));
};
const mayHold = () => document.querySelector("dialog[open] button[aria-describedby]") !== null;
const pressSafe = async () => {
  await pass(1_200);
  act(() => {
    document.querySelector<HTMLButtonElement>("dialog[open] button[data-unhurried]")?.click();
  });
  await pass(100);
};

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.useFakeTimers({ now: START });
  openDialogsAsJsdomCan();
  technicians += 1;
  technician = `7e000000-0000-4000-8000-${String(technicians).padStart(12, "0")}`;
  ids = 0;
  api = new FakeSos(() => `5e000000-0000-4000-8000-${String((ids += 1)).padStart(12, "0")}`);
  left = [];
  safeWaits = null;
  answerOfSafeWaits = null;
  isAnswerOfSafeLost = false;
  isUnasked = false;
  answerOfAskedWaits = null;
  vi.stubGlobal("fetch", contractChecked("tech", fake));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  draw(VISIT);
  await shield();
});

afterEach(async () => {
  await pass(30_000);
  act(() => {
    root.unmount();
    putAway();
    signedOutSos();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("lost, and the question after it, is known with nobody pressing once the signal is back", async () => {
  const one = await hold();
  one.reaches();
  isUnasked = true;
  await then(one.isLost);
  expect(said()).toContain(safety.failed);
  isUnasked = false;
  await pass(5_000);
  expect(said()).toContain(safety.sentBody);
});

it("is said not to have gone where ops had handled the one before it", async () => {
  const one = await hold();
  const two = await hold();
  await then(one.answers);
  expect(said()).toContain(safety.sentBody);
  api.handled();
  await then(two.isLost);
  expect(said()).toContain(safety.failed);
  expect(said()).not.toContain(safety.sentBody);
});

it("on another visit, lost after they said they are safe, is not said", async () => {
  const one = await hold();
  const two = await hold(OTHER);
  await then(two.answers);
  await pressSafe();
  await then(one.isLost);
  expect(said()).toContain(safety.safeSaid);
  expect(said()).not.toContain(safety.failed);
});

it.each(["the first", "the second"])("late, once they are safe, calls ops no more: %s", async (which) => {
  const holds = [await hold(), await hold()];
  const [soon, late] = which === "the first" ? holds.toReversed() : holds;
  await then(soon?.answers ?? gone);
  await pressSafe();
  await then(late?.answers ?? gone);
  expect(api.open?.safe).toBe(true);
  expect(said()).toContain(safety.safeSaid);
});

it("lost while ops had one open, and there after all once they are safe, calls ops no more", async () => {
  const one = await hold();
  const two = await hold();
  await then(one.answers);
  await then(two.isLost);
  expect(said()).toContain(safety.sentBody);
  await pressSafe();
  await then(two.reaches);
  expect(api.open?.safe).toBe(true);
});

it("is not hidden by a slow answer from before they were safe", async () => {
  const one = await hold();
  const two = await hold();
  await then(one.answers);
  two.reaches();
  await pressSafe();
  const three = await hold();
  await then(three.isLost);
  expect(said()).toContain(safety.failed);
  await then(two.answers);
  expect(said()).toContain(safety.failed);
  expect(said()).not.toContain(safety.sentBody);
});

it('held after an "I\'m safe" still on its way keeps ops called, and they are told so', async () => {
  const one = await hold();
  await then(one.answers);
  safeWaits = Promise.withResolvers();
  await pressSafe();
  const two = await hold();
  await then(two.answers);
  safeWaits.resolve(undefined);
  await pass(100);
  expect(api.open?.safe).toBe(false);
  expect(said()).not.toContain(safety.safeSaid);
  // Said again, of both.
  safeWaits = null;
  await pass(1_000);
  await pressSafe();
  expect(api.open?.safe).toBe(true);
  expect(said()).toContain(safety.safeSaid);
});

it.each(["safe", "handled"])("held again is not hidden by a slow answer that one before it is %s", async (how) => {
  const one = await hold();
  const two = await hold();
  await then(two.answers);
  await pressSafe();
  if (how === "handled") api.handled();
  one.reaches();
  const three = await hold();
  await then(three.answers);
  expect(said()).toContain(safety.sentBody);
  await then(one.answers);
  expect(api.open?.safe).toBe(false);
  expect(said()).toContain(safety.sentBody);
  expect(said()).not.toContain(safety.safeSaid);
  await pressSafe();
  expect(api.open?.safe).toBe(true);
});

it('held again before "I\'m safe" is answered keeps its visit for the next', async () => {
  const one = await hold();
  await then(one.answers);
  answerOfSafeWaits = Promise.withResolvers();
  await pressSafe();
  const two = await hold();
  await then(two.answers);
  answerOfSafeWaits.resolve(undefined);
  await pass(100);
  expect(said()).toContain(safety.sentBody);
  act(() => {
    void raiseSos({ on: "alarm", jobId: null });
  });
  await pass(100);
  expect(left).toHaveLength(3);
  expect(left.at(-1)?.visit).toBe(VISIT);
});

it("lost over a sign-out is said, though ops were last known to have one open", async () => {
  const one = await hold();
  await then(one.answers);
  api.handled();
  const two = await hold();
  act(signedOutSos);
  draw(null, null);
  await then(two.isLost);
  await pass(6_000);
  expect(said()).toContain(safety.failed);
  expect(keptUnsentSos()).not.toBeNull();
});

it("lost with another over a sign-out, the later first, is not still said to be on its way", async () => {
  const one = await hold();
  const two = await hold();
  act(signedOutSos);
  draw(null, null);
  await then(two.isLost);
  await then(one.isLost);
  await pass(6_000);
  expect(said()).toContain(safety.failed);
  expect(said()).not.toContain(safety.sending);
});

it("sent as they signed out is shown as they sign in again, once ops can be asked, and not again once closed", async () => {
  const one = await hold();
  await then(one.answers);
  await shut();
  act(signedOutSos);
  draw(null, null);
  isUnasked = true;
  draw(null);
  await pass(100);
  expect(said()).toBe("");
  isUnasked = false;
  await pass(5_000);
  expect(said()).toContain(safety.sentBody);
  expect(said()).toContain(safety.safe);
  await shut();
  await pass(20_000);
  expect(said()).toBe("");
});

it("answered once another's did not go, leaves that said, and is said as its own technician signs in", async () => {
  const one = await hold();
  act(signedOutSos);
  isUnasked = true;
  draw(null, technician.replace("7e", "7f"));
  const others = await hold();
  await then(others.isLost);
  await pass(6_000);
  expect(said()).toContain(safety.failed);
  act(signedOutSos);
  draw(null, null);
  await then(one.answers);
  expect(said()).toContain(safety.failed);
  expect(isFree()).toBe(false);
  isUnasked = false;
  draw(null);
  await pass(100);
  expect(said()).toContain(safety.sentBody);
});

it("said not to have gone is said no more once ops are known to have had it, and handled it", async () => {
  const one = await hold();
  one.reaches();
  isUnasked = true;
  await then(one.isLost);
  expect(said()).toContain(safety.failed);
  api.handled();
  isUnasked = false;
  await pass(5_000);
  expect(said()).not.toContain(safety.failed);
  expect(said()).not.toContain(safety.sentBody);
});

it("can be held again once ops have handled this phone's, and one from their other phone after it", async () => {
  const one = await hold();
  await then(one.answers);
  api.handled();
  await pass(1_000);
  api.raised({ headers: { "X-Client-Event-Id": crypto.randomUUID() } });
  await read();
  expect(said()).toContain(safety.sentBody);
  expect(mayHold()).toBe(false);
  api.handled();
  await read();
  expect(said()).not.toContain(safety.sentBody);
  expect(mayHold()).toBe(true);
});

it("can be held again once ops have handled the last, and one held before it that came after", async () => {
  const late = await hold();
  const last = await hold();
  await then(last.answers);
  api.handled();
  await pass(1_000);
  late.reaches();
  await read();
  expect(said()).toContain(safety.sentBody);
  api.handled();
  await read();
  expect(said()).not.toContain(safety.sentBody);
  expect(mayHold()).toBe(true);
});

it("said not to have gone is said no more once ops handled it, though they had a later one", async () => {
  const late = await hold();
  const lost = await hold();
  lost.reaches();
  isUnasked = true;
  await then(lost.isLost);
  api.handled();
  await pass(1_000);
  await then(late.answers);
  expect(said()).toContain(safety.failed);
  api.handled();
  isUnasked = false;
  await pass(5_000);
  expect(said()).not.toContain(safety.failed);
  expect(said()).not.toContain(safety.sentBody);
  expect(mayHold()).toBe(true);
});

it("said not to have gone, and answered late that ops handled it, does not hide a later one they have open", async () => {
  const late = await hold();
  const lost = await hold();
  lost.reaches();
  isUnasked = true;
  await then(lost.isLost);
  api.handled();
  isUnasked = false;
  const answer = Promise.withResolvers<undefined>();
  answerOfAskedWaits = answer;
  await pass(5_000);
  answerOfAskedWaits = null;
  isUnasked = true;
  await then(late.answers);
  expect(said()).toContain(safety.failed);
  isUnasked = false;
  answer.resolve(undefined);
  await pass(100);
  expect(api.open?.safe).toBe(false);
  expect(said()).toContain(safety.sentBody);
});

it('open is the one "I\'m safe" is said of, whatever a slow answer says of one before it', async () => {
  const slow = await hold();
  slow.reaches();
  api.handled();
  const now = await hold();
  await then(now.answers);
  await then(slow.answers);
  expect(said()).toContain(safety.sentBody);
  await pressSafe();
  expect(api.open?.safe).toBe(true);
  expect(said()).toContain(safety.safeSaid);
});

it('"I\'m safe" that ops have, its answer and the question lost, is known with nobody pressing', async () => {
  const one = await hold();
  await then(one.answers);
  isAnswerOfSafeLost = true;
  isUnasked = true;
  await pressSafe();
  expect(said()).toContain(safety.safeFailed);
  isUnasked = false;
  await pass(5_000);
  expect(said()).toContain(safety.safeSaid);
});

it("lost after they were safe, and read, leaves the shield's sheet to start afresh", async () => {
  const one = await hold();
  await then(one.answers);
  await pressSafe();
  const two = await hold();
  await then(two.isLost);
  await shut();
  await shield();
  for (const old of [safety.safeSaid, safety.failed, safety.sentBody]) expect(said()).not.toContain(old);
});

it("handled before the app is opened again is not said to be unsent", async () => {
  const one = await hold();
  one.reaches();
  api.handled();
  const mark = keptUnsentSos();
  // As the app opens for a technician it knows nothing of but the mark.
  technicians += 1;
  technician = `7e000000-0000-4000-8000-${String(technicians).padStart(12, "0")}`;
  if (mark !== null) keepUnsentSos({ ...mark, technician_id: technician });
  draw(null);
  await pass(6_000);
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(keptUnsentSos()).toBeNull();
});

it("sent as they signed out can be said safe once they are in again, though ops cannot be asked", async () => {
  const one = await hold();
  // The app between two of its screens: no sheet says so yet.
  act(() => {
    root.render(null);
  });
  act(signedOutSos);
  await then(one.answers);
  isUnasked = true;
  draw(null);
  await pass(700);
  await pressSafe();
  expect(api.open?.safe).toBe(true);
  expect(said()).toContain(safety.safeSaid);
});

it("lost over one they are safe after, is still said by an API from before holds had keys", async () => {
  api.isOlder = true;
  const one = await hold();
  await then(one.answers);
  await pressSafe();
  const two = await hold();
  await then(two.isLost);
  expect(said()).toContain(safety.failed);
  await pass(10_000);
  expect(said()).toContain(safety.failed);
});

it("that calls ops again after they were safe, as on such an API, is said to be with ops", async () => {
  api.isOlder = true;
  const one = await hold();
  const two = await hold();
  await then(one.answers);
  await pressSafe();
  expect(said()).toContain(safety.safeSaid);
  await then(two.answers);
  expect(api.open?.safe).toBe(false);
  expect(said()).toContain(safety.sentBody);
});

/** What a question is told is as the API stood when asked, and waits; the next is told at once, unless told to wait too. */
const askedAndWaits = async () => {
  const waits = Promise.withResolvers<undefined>();
  answerOfAskedWaits = waits;
  await pass(5_000);
  answerOfAskedWaits = null;
  return waits;
};

it("late to say ops had it and it is over, leaves it said until what stands now is answered", async () => {
  draw(VISIT);
  await shield();
  const first = await hold();
  isUnasked = true;
  const second = await hold();
  second.reaches();
  await then(second.isLost);
  expect(said()).toContain(safety.failed);
  // Ops handle that one. The question that says so is long on its way back, and the first hold raises another meanwhile.
  api.handled();
  isUnasked = false;
  const late = await askedAndWaits();
  await then(first.reaches);
  isUnasked = true;
  await then(first.answers);
  expect(said()).toContain(safety.failed);
  const now = Promise.withResolvers<undefined>();
  isUnasked = false;
  answerOfAskedWaits = now;
  await then(() => {
    late.resolve(undefined);
  });
  expect(said()).toContain(safety.failed);
  await then(() => {
    now.resolve(undefined);
  });
  expect(said()).toContain(safety.sentBody);
  expect(said()).not.toContain(safety.failed);
});

it('held after "I’m safe" and lost, is said still, though a late answer says ops had one open', async () => {
  draw(VISIT);
  await shield();
  const first = await hold();
  await then(first.answers);
  safeWaits = Promise.withResolvers<undefined>();
  await pressSafe();
  isUnasked = true;
  const again = await hold();
  await then(again.isLost);
  expect(said()).toContain(safety.failed);
  isUnasked = false;
  const late = await askedAndWaits();
  await then(() => {
    safeWaits?.resolve(undefined);
  });
  await then(() => {
    late.resolve(undefined);
  });
  await pass(20_000);
  expect(api.open?.safe).toBe(true);
  expect(said()).toContain(safety.failed);
});

it("is asked of afresh each time, never told what an earlier question is", async () => {
  draw(VISIT);
  const asks = vi.spyOn(globalThis, "fetch");
  answerOfAskedWaits = Promise.withResolvers<undefined>();
  await read();
  await read();
  expect(asks).toHaveBeenCalledTimes(2);
});

it("keeps its sheet, and may still be held, as the page it was opened from goes", async () => {
  draw(VISIT);
  await shield();
  expect(mayHold()).toBe(true);
  draw(null);
  await pass(700);
  expect(mayHold()).toBe(true);
});
