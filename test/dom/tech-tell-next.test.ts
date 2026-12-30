// What becomes of a word sent from Today (apps/tech/src/today/TellNext.tsx): said at the foot, and marked on its button,
// only where the API answered it sent the client, and never late, since the line names no client. A word that cannot go
// says why in the sheet. Every name and number is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { job as copy, today } from "../../apps/tech/src/content.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { SessionContext } from "../../apps/tech/src/session.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

openDialogsAsJsdomCan();

const JOB_ID = "22222222-2222-4222-8222-222222222221";
const ON_MY_WAY = { preset: "on_the_way", minutes: 20 };
const WORD = { id: "word", job_id: JOB_ID, kind: "update", state: "waiting", body: ON_MY_WAY } as unknown as Queued;

const STOPPED: Queued = { ...WORD, id: "step", kind: "check_in", state: "superseded" };

/** A set of the visit's photographs still on the phone, ahead of the word. */
const PHOTOS: Queued = { ...WORD, id: "set", kind: "before_photos" };

/** What the queue's round leaves, and how it ends. */
let left: readonly Queued[] = [];
let round: () => Promise<{ stopped: string | null }> = () => Promise.resolve({ stopped: null });
let went: boolean | undefined;

vi.mock("../../apps/tech/src/store/outbox.ts", () => ({
  queue: () => Promise.resolve(WORD),
  replay: () => round(),
  events: () => Promise.resolve(left),
  wordSent: () => went,
}));

const { TellNext } = await import("../../apps/tech/src/today/TellNext.tsx");

const STARTS_AT = "2030-07-01T05:00:00.000Z";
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
  const day = { state: "loaded", fromPhone: false, value: [{ id: JOB_ID, starts_at: STARTS_AT }] };
  const props = {
    telling: { job: JOB, who: "Rohit", startsAt: STARTS_AT },
    known: { day, states: new Map(), events },
    sent: {},
    onWent: (preset: string) => marked.push(preset),
    onClose: () => undefined,
  } as unknown as Parameters<typeof TellNext>[0];
  const session = { offline } as Parameters<typeof SessionContext.Provider>[0]["value"];
  act(() => {
    root.render(createElement(SessionContext.Provider, { value: session }, createElement(TellNext, props)));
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
  round = () => Promise.resolve({ stopped: null });
  marked.length = 0;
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

describe("a word sent from Today", () => {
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

  it.each([
    ["behind photographs that would not go up, with signal", [PHOTOS, WORD], false, undefined],
    ["behind them with none", [PHOTOS, WORD], true, today.offline.bar],
    ["alone", [WORD], false, today.offline.bar],
  ])("says there is no signal only where there is none: %s", async (_where, waiting, offline, said) => {
    left = waiting;
    round = () => Promise.resolve({ stopped: "offline" });
    open([], offline);
    await press();
    expect(saidNow()?.words).toBe(said);
    expect(marked).toEqual([]);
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
