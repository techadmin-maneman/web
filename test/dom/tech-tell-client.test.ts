// Message on the job (apps/tech/src/job/TellClient.tsx; docs/decisions/0145-technician-presets.md): on the way or
// running late, queued in the outbox, each word once and said to be sent only where the API sent it; a client without
// WhatsApp is called instead.
// Every name and number is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { job as copy } from "../../apps/tech/src/content.ts";
import type { SheetNews } from "../../apps/tech/src/job/useJobPage.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";
import { plain } from "../node/front-ends/plain-text.ts";

openDialogsAsJsdomCan();

const queued: { kind: string; jobId: string; body: unknown }[] = [];
/** What the phone has still to answer, where a test holds it. */
let kept: Promise<unknown> = Promise.resolve({});
/** Whether the API sends the word to the client. */
let isSent = true;

vi.mock("../../apps/tech/src/store/outbox.ts", () => ({
  queue: (kind: string, jobId: string, body: unknown) => {
    queued.push({ kind, jobId, body });
    return kept.then(() => ({ id: "word", job_id: jobId, kind, body, queued_at: Date.now() }));
  },
  replay: () => Promise.resolve({ stopped: null }),
  events: () => Promise.resolve([]),
  wordSent: () => isSent,
  onChange: () => () => undefined,
}));

const { TellClient } = await import("../../apps/tech/src/job/TellClient.tsx");

const JOB = {
  id: "22222222-2222-4222-8222-222222222221",
  address: null,
  client: { name: "Rohit Malhotra", mobile: "+919810000001", note: null, whatsapp: true },
  progress: { checked_in_at: null, started_at: null, outcome: null },
} as unknown as Job;

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  queued.length = 0;
  kept = Promise.resolve({});
  isSent = true;
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const NOTHING_NEW: SheetNews = {
  change: null,
  isBegun: false,
  events: [],
  offline: false,
  onSheet: () => undefined,
  readAgain: () => undefined,
};

const draw = (job: Job, news: Partial<SheetNews> = {}) => {
  act(() => {
    root.render(createElement(TellClient, { job, sheets: { ...NOTHING_NEW, ...news } }));
  });
};

const press = async (label: string) => {
  await act(async () => {
    [...page.querySelectorAll("button")].find((each) => each.textContent.trim() === label)?.click();
    await answered();
  });
};

/** The words in the sheet the card's button opens; the sheet is a dialog drawn into the body. */
const pressInSheet = async (label: string) => {
  await act(async () => {
    [...document.querySelectorAll<HTMLButtonElement>("dialog button")]
      .find((each) => each.textContent.trim() === label)
      ?.click();
    await answered();
  });
};

describe("telling the client from the card", () => {
  it("queues on the way with the minutes chosen, once: a second tap of the same word sends nothing", async () => {
    draw(JOB);
    await press(copy.messageShort);
    await pressInSheet(copy.tell.minute(30));
    await pressInSheet(copy.tell.onTheWay(30));
    expect(queued).toEqual([{ kind: "update", jobId: JOB.id, body: { preset: "on_the_way", minutes: 30 } }]);
    expect(plain(page.textContent)).toContain("Sent: on my way, 30 min");

    await press(copy.messageShort);
    const onTheWay = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find((each) =>
      each.textContent.trim().startsWith("Sent at"),
    );
    expect(onTheWay?.hasAttribute("disabled")).toBe(true);
  });

  it("marks nothing as sent where the API sent the client none", async () => {
    isSent = false;
    draw(JOB);
    await press(copy.messageShort);
    await pressInSheet(copy.tell.onTheWay(20));
    expect(queued).toHaveLength(1);
    expect(page.textContent).not.toContain("Sent");
    await press(copy.messageShort);
    expect(document.querySelector("dialog")?.textContent).not.toContain("Sent at");
  });

  it.each(["changed", "begun"] as const)(
    "takes no word once the visit has %s beneath the open sheet",
    async (change) => {
      draw(JOB);
      await press(copy.messageShort);
      draw(JOB, { change });
      expect(document.querySelector("dialog")?.textContent).toContain(copy.changed.title);
      await pressInSheet(copy.tell.onTheWay(20));
      expect(queued).toHaveLength(0);
    },
  );

  it("shows only the word pressed on its way, and the other one waiting", async () => {
    let answer: (kept: unknown) => void = () => undefined;
    kept = new Promise((done) => {
      answer = done;
    });
    draw(JOB);
    await press(copy.messageShort);
    await pressInSheet(copy.tell.late(20));
    const word = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find((each) =>
        each.textContent.includes(label),
      );
    expect(word(copy.tell.late(20))?.getAttribute("aria-busy")).toBe("true");
    expect(word(copy.tell.onTheWay(20))?.getAttribute("aria-busy")).toBeNull();
    expect(word(copy.tell.onTheWay(20))?.dataset.settling).toBe("true");
    await pressInSheet(copy.tell.onTheWay(20));
    expect(queued).toHaveLength(1);
    await act(async () => {
      answer({});
      await answered();
    });
  });

  it("goes once they have checked in: the client hears of the arrival on their own", () => {
    draw({ ...JOB, progress: { ...JOB.progress, checked_in_at: "2030-07-01T05:00:00.000Z" } });
    expect(page.querySelectorAll("button")).toHaveLength(0);
    // Their own check-in, still waiting for signal.
    draw(JOB, { isBegun: true });
    expect(page.querySelectorAll("button")).toHaveLength(0);
  });

  it("asks for a call where the client takes no WhatsApp messages about visits", () => {
    draw({ ...JOB, client: { ...JOB.client, whatsapp: false } } as Job);
    expect(page.textContent).toContain(copy.tell.noWhatsApp("Rohit"));
    expect(page.querySelectorAll("button")).toHaveLength(0);
  });

  it("no longer says a word was sent once the client stops taking them", async () => {
    draw(JOB);
    await press(copy.messageShort);
    await pressInSheet(copy.tell.onTheWay(20));
    expect(plain(page.textContent)).toContain("Sent: on my way, 20 min");

    draw({ ...JOB, client: { ...JOB.client, whatsapp: false } } as Job);
    expect(page.textContent).toContain(copy.tell.noWhatsApp("Rohit"));
    expect(page.textContent).not.toContain("Sent");
  });
});
