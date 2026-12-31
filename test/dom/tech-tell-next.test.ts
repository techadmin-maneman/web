// What becomes of a word sent from Today or the job (apps/tech/src/job/TellNext.tsx): said at the foot, and marked on its button,
// only where the API answered it sent the client, and never late, since the line names no client. A word that cannot go
// says why in the sheet. Every name and number is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { job as copy, today } from "../../apps/tech/src/content.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

openDialogsAsJsdomCan();

const JOB_ID = "22222222-2222-4222-8222-222222222221";
const ON_MY_WAY = { preset: "on_the_way", minutes: 20 };
const WORD = {
  id: "word",
  job_id: JOB_ID,
  kind: "update",
  state: "waiting",
  body: ON_MY_WAY,
  queued_at: Number.MAX_SAFE_INTEGER,
} as unknown as Queued;
/** What the queue gives back: this press's word, or one another window had there first. */
let kept = WORD;

const STOPPED: Queued = { ...WORD, id: "step", kind: "check_in", state: "superseded" };

/** A set of the visit's photographs still on the phone, ahead of the word. */
const PHOTOS: Queued = { ...WORD, id: "set", kind: "before_photos" };

/** What the queue's round leaves, and how it ends. */
let left: readonly Queued[] = [];
let round: () => Promise<{ stopped: string | null; notUp?: boolean }> = () => Promise.resolve({ stopped: null });
let went: boolean | undefined;
/** Those told as the queue changes. */
const watching = new Set<() => void>();

vi.mock("../../apps/tech/src/store/outbox.ts", () => ({
  queue: () => Promise.resolve(kept),
  replay: () => round(),
  events: () => Promise.resolve(left),
  wordSent: () => went,
  onChange: (listener: () => void) => {
    watching.add(listener);
    return () => watching.delete(listener);
  },
}));

const { TellNext } = await import("../../apps/tech/src/job/TellNext.tsx");

const JOB = {
  id: JOB_ID,
  client: { name: "Rohit Malhotra", mobile: "+919810000001", note: null, whatsapp: true },
  progress: { checked_in_at: null, started_at: null, outcome: null },
} as unknown as Job;

let page: HTMLDivElement;
let root: Root;
const marked: string[] = [];

/** The sheet, with what the queue holds of the visit, and whether there is signal. */
function open(events: readonly Queued[], offline = false): void {
  const props = {
    telling: { job: JOB, who: "Rohit" },
    isChanged: false,
    events,
    offline,
    sent: {},
    onWent: (preset: string) => marked.push(preset),
    onClose: () => undefined,
  } as unknown as Parameters<typeof TellNext>[0];
  act(() => {
    root.render(createElement(TellNext, props));
  });
}

const word = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find((each) => each.textContent.trim() === label);

async function press(label = copy.tell.onTheWay(20)): Promise<void> {
  await act(async () => {
    word(label)?.click();
    await answered();
  });
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  left = [];
  went = undefined;
  kept = WORD;
  round = () => Promise.resolve({ stopped: null });
  marked.length = 0;
  watching.clear();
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

describe("a word sent to a client", () => {
  it("is said to be sent, and marked, once the API has sent it", async () => {
    went = true;
    open([]);
    await press();
    expect(saidNow()?.words).toBe(copy.tell.sent(copy.tell.onTheWay(20)));
    expect(marked).toEqual(["on_the_way"]);
  });

  it("says nothing of its own, and marks nothing, where the API refused it: the strip for stopped work does", async () => {
    left = [{ ...WORD, state: "refused" }];
    open([]);
    await press();
    expect(saidNow()).toBeNull();
    expect(marked).toEqual([]);
  });

  it("is marked and not said where its round took longer than fifteen seconds, as behind photographs", async () => {
    went = true;
    const pressed = Date.now();
    round = async () => {
      await Promise.resolve();
      vi.spyOn(Date, "now").mockReturnValue(pressed + 16_000);
      return { stopped: null };
    };
    open([]);
    await press();
    expect(saidNow()).toBeNull();
    expect(marked).toEqual(["on_the_way"]);
  });

  it("is said not to have gone, and marked as nothing, where another window's word was waiting in its place", async () => {
    went = true;
    open([]);
    await press(copy.tell.late(20));
    expect(saidNow()).toMatchObject({ words: copy.tell.unsent, tone: "failed" });
    expect(marked).toEqual([]);
  });

  it("is said not to have gone, and marked as nothing, where the API answers that the client does not have it", async () => {
    went = false;
    open([]);
    await press();
    expect(saidNow()).toMatchObject({ words: copy.tell.notSent, tone: "failed" });
    expect(marked).toEqual([]);
  });

  it.each([
    ["behind photographs that would not go up, with signal", [PHOTOS, WORD], true, false, undefined],
    ["behind them with none", [PHOTOS, WORD], true, true, today.offline.bar],
    ["its own try failing at our end, another visit's photographs held", [WORD], true, true, undefined],
    ["alone", [WORD], false, false, today.offline.bar],
  ])("says there is no signal only where there is none: %s", async (_where, waiting, notUp, offline, said) => {
    left = waiting;
    round = () => Promise.resolve({ stopped: "offline", notUp });
    open([], offline);
    await press();
    expect(saidNow()?.words).toBe(said);
    expect(marked).toEqual([]);
  });

  it.each([
    ["sent the client", true, ["on_the_way"]],
    ["did not", false, []],
  ])("kept with no signal, is marked as it lands later, once, and only where the API %s", async (_it, sent, marks) => {
    left = [WORD];
    round = () => Promise.resolve({ stopped: "offline" });
    open([], true);
    await press();
    const change = () => {
      for (const listener of watching) listener();
    };
    change();
    expect(marked).toEqual([]);

    forgetSaid();
    left = [];
    went = sent;
    change();
    change();
    expect(marked).toEqual(marks);
    expect(watching.size).toBe(0);
    expect(saidNow()).toBeNull();
  });

  it.each([
    ["with signal", [STOPPED], false],
    ["with none, a word waiting too", [STOPPED, WORD], true],
  ])("cannot be pressed behind a step of the visit that was stopped, %s, and says so", (_signal, events, offline) => {
    open(events, offline);
    expect(document.querySelector("dialog")?.textContent).toContain(copy.tell.unsent);
    expect(document.querySelector("dialog")?.textContent).not.toContain(today.offline.bar);
    expect(word(copy.tell.onTheWay(20))?.disabled).toBe(true);
    expect(word(copy.tell.late(20))?.disabled).toBe(true);
  });
});
