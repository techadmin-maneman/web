// What becomes of a word sent from Today or the job (apps/tech/src/job/TellNext.tsx, job/words.ts, store/words.ts): said at
// the foot as the API answers it, by the client's name where it comes late or was pressed in another window, and held on its
// button for as long as the API would hold it back. A word that cannot go says why in the sheet. Every name and number is
// made up.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { job as copy, today } from "../../apps/tech/src/content.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { clearing } from "../../apps/tech/src/store/db.ts";
import { lastWent, pressedHere, wordAnswered } from "../../apps/tech/src/store/words.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { plain } from "../node/front-ends/plain-text.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

openDialogsAsJsdomCan();

const JOB_ID = "22222222-2222-4222-8222-222222222221";
const STARTS_AT = "2030-07-01T05:00:00.000Z";
const MOVED_TO = "2030-07-02T05:00:00.000Z";
const NOW = Date.parse("2030-07-01T04:10:00.000Z");
const MINUTE = 60_000;

const JOB = {
  id: JOB_ID,
  client: { name: "Rohit Malhotra", mobile: "+919810000001", note: null, whatsapp: true },
  progress: { checked_in_at: null, started_at: null, outcome: null },
} as unknown as Job;

interface Pressed {
  readonly preset?: "on_the_way" | "running_late";
  readonly minutes?: number;
  readonly queued_at?: number;
  readonly starts_at?: string;
}
let words = 0;
const wordOf = ({ preset = "on_the_way", minutes = 20, queued_at = Date.now(), starts_at = STARTS_AT }: Pressed = {}) =>
  ({
    id: `word ${String((words += 1))}`,
    job_id: JOB_ID,
    kind: "update",
    state: "waiting",
    body: { preset, minutes },
    queued_at,
    starts_at,
  }) as unknown as Queued;

/** What the queue holds after a round, and how the round ends. */
let left: (word: Queued) => readonly Queued[] = () => [];
let round: () => Promise<{ stopped: string | null; notUp?: boolean }> = () => Promise.resolve({ stopped: null });
/** What the API answers the word pressed in the round that follows, if it does. */
let answer: boolean | null = null;
let last: Queued = wordOf();
let kept: Job | null = JOB;

vi.mock("../../apps/tech/src/store/outbox.ts", () => ({
  queue: (_kind: string, _id: string, body: { preset: "on_the_way"; minutes: number }, starts_at: string) => {
    last = wordOf({ ...body, starts_at });
    return Promise.resolve(last);
  },
  replay: async () => {
    const ended = await round();
    if (answer !== null) {
      wordAnswered(last, answer);
      answer = null;
    }
    return ended;
  },
  events: () => Promise.resolve(left(last)),
}));
vi.mock("../../apps/tech/src/store/jobs.ts", () => ({ keptJob: () => Promise.resolve(kept) }));

const { TellNext } = await import("../../apps/tech/src/job/TellNext.tsx");
const { useWordsSaid } = await import("../../apps/tech/src/job/words.ts");

function Says(): null {
  useWordsSaid();
  return null;
}

let page: HTMLDivElement;
let root: Root;

/** The sheet over the app that says what became of a word, with what the queue holds of the visit. */
function open(events: readonly Queued[] = [], { offline = false, startsAt = STARTS_AT } = {}): void {
  const props = {
    telling: { job: JOB, who: "Rohit", startsAt },
    isChanged: false,
    events,
    offline,
    onClose: () => undefined,
  };
  act(() => {
    root.render(createElement(Fragment, null, createElement(Says), createElement(TellNext, props)));
  });
}

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("dialog button")];
const word = (label: string) => buttons().find((each) => each.textContent.trim() === label);
const held = () =>
  buttons()
    .filter((each) => each.textContent.startsWith("Sent at"))
    .map((each) => each.disabled);

async function press(label = copy.tell.onTheWay(20)): Promise<void> {
  await act(async () => {
    word(label)?.click();
    await answered();
  });
}

const choose = (minutes: number) => {
  act(() => {
    document.querySelectorAll<HTMLElement>("dialog [role=radio]").forEach((each) => {
      if (each.textContent.trim() === copy.tell.minute(minutes)) each.click();
    });
  });
};

/** A word the API answers with no sheet of its own waiting on it. */
async function lands(event: Queued, isSent = true): Promise<void> {
  await act(async () => {
    wordAnswered(event, isSent);
    await answered();
  });
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  clearing();
  left = () => [];
  answer = null;
  kept = JOB;
  round = () => Promise.resolve({ stopped: null });
  forgetSaid();
  hearSaid();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
});

const SENT = copy.tell.sent(copy.tell.onTheWay(20));

describe("what became of a word", () => {
  it.each([
    ["sent", true, { words: SENT, tone: "done" }],
    ["not sent", false, { words: copy.tell.notSent, tone: "failed" }],
  ])("is said as it was pressed just now: %s", async (_it, isSent, said) => {
    answer = isSent;
    open();
    await press();
    expect(saidNow()).toMatchObject(said);
    expect(held()).toEqual(isSent ? [true] : []);
  });

  it("is not said of one the API refused: the strip for stopped work does", async () => {
    left = (each) => [{ ...each, state: "refused" }];
    open();
    await press();
    expect(saidNow()).toBeNull();
    expect(held()).toEqual([]);
  });

  it.each([
    ["sent", true, `Rohit · ${plain(SENT)}`],
    ["not sent", false, `Rohit · ${copy.tell.notSent}`],
  ])("names the client where it lands late: %s", async (_it, isSent, said) => {
    const event = wordOf({ queued_at: NOW - 16_000 });
    pressedHere(event);
    open();
    await lands(event, isSent);
    expect(plain(saidNow()?.words ?? "")).toBe(said);
  });

  it("names the client of a word another window of the app was pressed for", async () => {
    open();
    await lands(wordOf());
    expect(plain(saidNow()?.words ?? "")).toBe(`Rohit · ${plain(SENT)}`);
  });

  it("is not said late where the phone no longer keeps the visit", async () => {
    kept = null;
    open();
    await lands(wordOf({ queued_at: NOW - 16_000 }));
    expect(saidNow()).toBeNull();
  });

  it("is said once the screens are here, of a word answered before them", async () => {
    wordAnswered(wordOf(), true);
    open();
    await act(answered);
    expect(plain(saidNow()?.words ?? "")).toBe(`Rohit · ${plain(SENT)}`);
  });

  it.each([
    ["behind photographs that would not go up, with signal", true, true, false, undefined],
    ["behind them with none", true, true, true, today.offline.bar],
    ["its own try failing at our end, another visit's photographs held", false, true, true, undefined],
    ["alone", false, false, false, today.offline.bar],
  ])("says there is no signal only where there is none: %s", async (_where, isBehind, notUp, offline, said) => {
    left = (each) => (isBehind ? [{ ...each, id: "set", kind: "before_photos" }, each] : [each]);
    round = () => Promise.resolve({ stopped: "offline", notUp });
    open([], { offline });
    await press();
    expect(saidNow()?.words).toBe(said);
    expect(held()).toEqual([]);
  });

  it("says nothing of a word whose place a later one took", async () => {
    left = () => [wordOf({ minutes: 45 })];
    round = () => Promise.resolve({ stopped: "offline" });
    open([], { offline: true });
    await press();
    expect(saidNow()).toBeNull();
  });
});

describe("a word that went", () => {
  it("holds its own button, for the minutes that went alone", async () => {
    open();
    await lands(wordOf());
    expect(held()).toEqual([true]);
    expect(word(copy.tell.late(20))?.disabled).toBe(false);
    choose(45);
    expect(held()).toEqual([]);
    expect(word(copy.tell.onTheWay(45))?.disabled).toBe(false);
  });

  it("gives its button back once another word has gone", async () => {
    open();
    await lands(wordOf());
    await lands(wordOf({ preset: "running_late" }));
    expect(word(copy.tell.onTheWay(20))?.disabled).toBe(false);
    expect(held()).toEqual([true]);
  });

  it.each([
    ["just under ten minutes", 10 * MINUTE - 1, [true]],
    ["ten minutes", 10 * MINUTE, []],
  ])("holds its button from its press, not from when it went: %s", async (_long, ago, isHeld) => {
    open();
    await lands(wordOf({ queued_at: NOW - ago }));
    expect(held()).toEqual(isHeld);
  });

  it("marks nothing of the visit at another start", async () => {
    open([], { startsAt: MOVED_TO });
    await lands(wordOf());
    expect(held()).toEqual([]);
    expect(lastWent(JOB_ID, STARTS_AT)?.word.minutes).toBe(20);
  });

  it("is forgotten as the phone changes hands, and not said to the next", async () => {
    wordAnswered(wordOf(), true);
    clearing();
    expect(lastWent(JOB_ID, STARTS_AT)).toBeUndefined();
    open();
    await act(answered);
    expect(saidNow()).toBeNull();
    expect(held()).toEqual([]);
  });
});

describe("a word that waits", () => {
  it("gives the last that went its button back, to take the waiting one's place", async () => {
    open();
    await lands(wordOf());
    expect(held()).toEqual([true]);
    open([wordOf({ minutes: 45 })]);
    expect(held()).toEqual([]);
    expect(word(copy.tell.onTheWay(20))?.disabled).toBe(false);
  });

  it.each([
    ["with none", true],
    ["with signal", false],
  ])("leaves every word live, and says there is no signal only where there is none: %s", (_signal, offline) => {
    open([wordOf()], { offline });
    expect(word(copy.tell.onTheWay(20))?.disabled).toBe(false);
    expect(word(copy.tell.late(20))?.disabled).toBe(false);
    const said = document.querySelector("dialog")?.textContent;
    expect(said?.includes(today.offline.bar)).toBe(offline);
    expect(said).not.toContain(copy.tell.unsent);
  });

  it.each([
    ["with signal", false],
    ["with none, a word waiting too", true],
  ])("holds every word behind a step of the visit that was stopped, %s, and says so", (_signal, offline) => {
    const step: Queued = { ...wordOf(), kind: "check_in", state: "superseded" };
    open(offline ? [step, wordOf()] : [step], { offline });
    expect(document.querySelector("dialog")?.textContent).toContain(copy.tell.unsent);
    expect(document.querySelector("dialog")?.textContent).not.toContain(today.offline.bar);
    expect(word(copy.tell.onTheWay(20))?.disabled).toBe(true);
    expect(word(copy.tell.late(20))?.disabled).toBe(true);
  });
});
