// An SOS that did not reach ops (apps/tech/src/lib/sos.ts, apps/tech/src/frame/Safety.tsx): said over whatever screen the
// technician is on by then, over any panel open on it, and after the app was closed, with when it was tried; never over
// one the API holds, nor to another technician; gone once it has gone or the technician puts it away, by its cross and
// nothing else.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Safety, UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { safety } from "../../apps/tech/src/content.ts";
import { onNewScreen, putAway, raiseSos, saySafe, signedOutSos, useSos } from "../../apps/tech/src/lib/sos.ts";
import { keepUnsentSos, keptUnsentSos } from "../../apps/tech/src/store/unsent-sos.ts";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { topmost } from "../../packages/ui/useModal.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { plain } from "../node/front-ends/plain-text.ts";
import { renderHook } from "./render-hook.ts";

/** 4:12 pm in India. */
const TRIED = "2026-11-12T10:42:00.000Z";
const RAVI = "7e000000-0000-4000-8000-000000000001";
const SAMEER = "7e000000-0000-4000-8000-000000000002";
const OWN = { id: "5e000000-0000-4000-8000-000000000001", sent_at: TRIED, safe: false };

let page: HTMLDivElement;
let root: Root;
/** What each call is answered with, by its method: the SOS raised, and the one the API holds. */
let post: () => Promise<Response>;
let held: () => Promise<Response>;
let posts: number;

const noAnswer = () => Promise.reject(new TypeError("Failed to fetch"));
const holds = (sos: typeof OWN | null) => () => Promise.resolve(Response.json({ sos }));
const raised = () => Promise.resolve(Response.json(OWN, { status: 201 }));

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.useFakeTimers({ now: new Date(TRIED) });
  openDialogsAsJsdomCan();
  posts = 0;
  post = noAnswer;
  held = holds(null);
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      if (!url.endsWith("/api/tech/sos")) return Promise.resolve(notTheApi());
      if (init?.method !== "POST") return held();
      posts += 1;
      return post();
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
    putAway();
    signedOutSos();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The app's frame, over a visit's screen or one with no shield, for whoever is signed in: null, the sign-in. */
const on = (screen: "visit" | "today", technician: string | null = RAVI) => {
  act(() => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(UnsentSos, { key: technician ?? "out", technician }),
        screen === "visit" ? createElement(Safety, { key: "visit", jobId: null }) : null,
      ),
    );
  });
};

const wait = async (ms = 20_000) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const sheets = () => [...document.querySelectorAll("dialog[open]")].filter((one) => !one.closest("[data-leaving]"));
const said = () => sheets()[0]?.querySelector('[role="alert"]')?.textContent;
const NOT_SENT = `${safety.notSent("4:12 pm")}${safety.failed}`;

const raise = () => {
  act(() => {
    void raiseSos(null);
  });
};
const close = (sheet: Element | undefined = sheets()[0]) => {
  act(() => {
    sheet?.querySelector<HTMLButtonElement>(`button[aria-label="${safety.close}"]`)?.click();
    sheet?.dispatchEvent(new Event("close"));
  });
};

describe("said", () => {
  it.each(["visit", "today"] as const)("on the screen the technician is on by then: %s", async (screen) => {
    on("visit");
    raise();
    on(screen);
    expect(sheets()).toHaveLength(0);
    await wait();
    expect(sheets()).toHaveLength(1);
    expect(said()).toBe(NOT_SENT);
  });

  it("once: closed, it is known, and the mark has gone", async () => {
    on("today");
    raise();
    await wait();
    close();
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("as the app opens again: it is marked before it goes, with whose it is and the visit it was raised on", async () => {
    on("today");
    act(() => {
      void raiseSos("a1000000-0000-4000-8000-000000000001");
    });
    expect(keptUnsentSos()).toEqual({
      at: TRIED,
      job_id: "a1000000-0000-4000-8000-000000000001",
      technician_id: RAVI,
    });
    await wait();
  });

  it("hours later with the time it was tried, and its day once that has gone", async () => {
    keepUnsentSos({ at: TRIED, job_id: null, technician_id: RAVI });
    vi.setSystemTime(new Date("2026-11-12T16:30:00.000Z"));
    on("today");
    await wait();
    expect(said()).toBe(NOT_SENT);
    close();

    keepUnsentSos({ at: TRIED, job_id: null, technician_id: RAVI });
    vi.setSystemTime(new Date("2026-11-13T04:00:00.000Z"));
    act(() => {
      root.render(null);
    });
    on("today");
    await wait();
    expect(plain(said() ?? "")).toContain("Not sent, Thu 12 Nov, 4:12 pm");
  });

  /** The frame's, and another panel on the screen with a box in it. */
  const withAnother = (another: boolean) => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(UnsentSos, { key: RAVI, technician: RAVI }),
          another &&
            createElement(
              Sheet,
              { key: "other", title: "Another", closeLabel: "Close" },
              createElement("input", { defaultValue: "" }),
            ),
        ),
      );
    });
  };
  const box = () => document.querySelector("input");

  it("over another panel at once, which keeps what was typed in it", async () => {
    withAnother(true);
    const typed = box();
    if (typed === null) throw new Error("no box");
    typed.value = "Lace lifting at the left";
    raise();
    await wait();
    expect(topmost()?.textContent).toContain(safety.failed);
    close(topmost());
    expect(sheets().map((one) => one.querySelector("h2")?.textContent)).toEqual(["Another"]);
    expect(box()).toBe(typed);
    expect(typed.value).toBe("Lace lifting at the left");
  });

  it("over a panel that opens by itself once it is said", async () => {
    withAnother(false);
    raise();
    await wait();
    withAnother(true);
    expect(sheets()).toHaveLength(2);
    expect(topmost()?.textContent).toContain(safety.failed);
  });
});

it("never takes a later SOS for the one they said they were safe from", async () => {
  on("today");
  const told = Promise.withResolvers<Response>();
  let raisedYet = 0;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url.endsWith("/safe")) return told.promise;
    if (init?.method !== "POST") return Promise.resolve(notTheApi());
    raisedYet += 1;
    const id = `5e000000-0000-4000-8000-00000000000${String(raisedYet)}`;
    return Promise.resolve(Response.json({ ...OWN, id }, { status: 201 }));
  });
  const { current, unmount } = renderHook(() => useSos());
  raise();
  await wait(4000);
  void saySafe();
  act(onNewScreen);
  raise();
  await wait(4000);
  expect(raisedYet).toBe(2);
  told.resolve(Response.json({ ...OWN, safe: true }));
  await wait(0);
  expect(current().sos).toMatchObject({ state: "sent", safe: false });
  unmount();
});

describe("not said, as the API holds it", () => {
  it("where its answer was lost", async () => {
    held = holds(OWN);
    on("today");
    raise();
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("where the sheet had read so, and the API cannot be asked by the time the answer is lost", async () => {
    const { promise, reject } = Promise.withResolvers<Response>();
    post = () => promise;
    held = holds(OWN);
    on("visit");
    raise();
    await wait(4000);
    act(() => {
      page.querySelector("button")?.click();
    });
    await wait(0);
    expect(sheets()[0]?.textContent).toContain(safety.sentBody);
    held = noAnswer;
    reject(new TypeError("Failed to fetch"));
    await wait();
    expect(sheets()[0]?.textContent).toContain(safety.sentBody);
    expect(said()).toBeUndefined();
  });

  it("as the app opens again", async () => {
    keepUnsentSos({ at: TRIED, job_id: null, technician_id: RAVI });
    held = holds(OWN);
    on("today");
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("any more, once the signal comes back and it can be asked", async () => {
    held = noAnswer;
    on("today");
    raise();
    await wait();
    expect(said()).toBe(NOT_SENT);
    held = holds(OWN);
    window.dispatchEvent(new Event("online"));
    await wait(0);
    expect(said()).toBeUndefined();
    expect(sheets()[0]?.textContent).toContain(safety.sent("4:12 pm"));
  });
});

it("is said still where the API holds only one they said they are safe after", async () => {
  held = holds({ ...OWN, safe: true });
  on("today");
  raise();
  await wait();
  expect(said()).toBe(NOT_SENT);
});

it("goes at the second try, and says so in the same sheet", async () => {
  on("today");
  raise();
  await wait();
  post = raised;
  raise();
  expect(said()).toBeUndefined();
  await wait();
  expect(sheets()).toHaveLength(1);
  expect(sheets()[0]?.textContent).toContain(safety.sent("4:12 pm"));
  expect(keptUnsentSos()).toBeNull();
});

it("goes again though the one before is on its way, and one that reached ops is not undone by one that did not", async () => {
  const { promise, reject } = Promise.withResolvers<Response>();
  post = () => promise;
  on("visit");
  raise();
  await wait(4000);
  post = raised;
  raise();
  await wait(4000);
  expect(posts).toBe(2);
  reject(new TypeError("Failed to fetch"));
  held = noAnswer;
  await wait();
  expect(sheets()).toHaveLength(0);
  expect(keptUnsentSos()).toBeNull();
});

it("keeps its mark, put away, while another is on its way", async () => {
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  on("today");
  for (const { promise } of [first, second]) {
    post = () => promise;
    raise();
    await wait(1000);
  }
  first.reject(new TypeError("Failed to fetch"));
  await wait(1000);
  expect(said()).toBe(NOT_SENT);
  close();
  expect(keptUnsentSos()).not.toBeNull();
  second.reject(new TypeError("Failed to fetch"));
  await wait();
  expect(said()).toBe(NOT_SENT);
});

describe("saying it did not go", () => {
  const ways: readonly (readonly [string, (sheet: Element) => void])[] = [
    [
      "a tap outside",
      (sheet) => {
        const at = { bubbles: true, clientX: 5, clientY: 5 };
        sheet.dispatchEvent(new MouseEvent("pointerdown", at));
        sheet.dispatchEvent(new MouseEvent("click", at));
        if (!(sheet as HTMLDialogElement).open) sheet.dispatchEvent(new Event("close"));
      },
    ],
    [
      "Escape",
      (sheet) => {
        if (!sheet.dispatchEvent(new Event("cancel", { cancelable: true }))) return;
        (sheet as HTMLDialogElement).close();
        sheet.dispatchEvent(new Event("close"));
      },
    ],
    [
      "a phone's Back",
      (sheet) => {
        (sheet as HTMLDialogElement).close();
        sheet.dispatchEvent(new Event("close"));
      },
    ],
  ];

  it.each((["visit", "today"] as const).flatMap((screen) => ways.map((way) => [screen, ...way] as const)))(
    "over %s, stays through %s",
    async (screen, _, leave) => {
      on(screen);
      raise();
      await wait();
      act(() => {
        const [sheet] = sheets();
        if (sheet !== undefined) leave(sheet);
      });
      expect(said()).toBe(NOT_SENT);
      expect(keptUnsentSos()).not.toBeNull();
    },
  );

  it("stays through a press on its cross made as it opens, and goes by the next", async () => {
    keepUnsentSos({ at: TRIED, job_id: null, technician_id: RAVI });
    on("today");
    await wait(400);
    expect(said()).toBe(NOT_SENT);
    close();
    expect(said()).toBe(NOT_SENT);
    await wait(500);
    close();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });
});

describe("the session ending", () => {
  const end = () => {
    act(signedOutSos);
  };

  it("after it failed, leaves it said over the sign-in with the calls alone, and again as they sign in", async () => {
    on("today");
    raise();
    await wait();
    end();
    on("today", null);
    await wait();
    expect(said()).toBe(NOT_SENT);
    expect(sheets()[0]?.querySelector("button[aria-describedby]")).toBeNull();
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    on("today", RAVI);
    await wait();
    expect(said()).toBe(NOT_SENT);
  });

  it("with the app closed since, is said over the sign-in with both calls, until its cross", async () => {
    keepUnsentSos({ at: TRIED, job_id: null, technician_id: RAVI });
    held = () => Promise.reject(new Error("asked with nobody signed in"));
    on("today", null);
    expect(said()).toBe(NOT_SENT);
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    await wait(600);
    close();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("leaves nothing of it to another who signs in", async () => {
    on("today");
    raise();
    await wait();
    end();
    on("today", SAMEER);
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  /** One raised, and signed out before its answer: `fail` gives it. */
  const signedOutAsItGoes = async () => {
    const { promise, reject } = Promise.withResolvers<Response>();
    post = () => promise;
    on("visit");
    raise();
    await wait(4000);
    end();
    on("today", null);
    return () => {
      reject(new TypeError("Failed to fetch"));
    };
  };

  it("while it goes, is said over the sign-in with the calls alone, and again as they sign in", async () => {
    const fail = await signedOutAsItGoes();
    fail();
    await wait();
    expect(said()).toBe(NOT_SENT);
    expect(sheets()[0]?.querySelector("button[aria-describedby]")).toBeNull();
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    on("today", RAVI);
    await wait();
    expect(said()).toBe(NOT_SENT);
  });

  it("while it goes, says over the sign-in that it is on its way still, and then that it went", async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    post = () => promise;
    on("visit");
    raise();
    await wait(1000);
    end();
    on("today", null);
    await wait(5000);
    expect(sheets()[0]?.textContent).toContain(safety.sending);
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    resolve(await raised());
    await wait(0);
    expect(sheets()[0]?.textContent).toContain(safety.sent("4:12 pm"));
    // "I'm safe" needs them signed in.
    expect(sheets()[0]?.textContent).not.toContain(safety.safe);
    expect(keptUnsentSos()).toBeNull();
  });

  it("while it goes, is never said to another who has signed in before it fails", async () => {
    const fail = await signedOutAsItGoes();
    on("today", SAMEER);
    await wait(0);
    fail();
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("over the sign-in, is taken away as another signs in", async () => {
    const fail = await signedOutAsItGoes();
    fail();
    await wait();
    on("today", SAMEER);
    expect(sheets()).toHaveLength(0);
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("while it goes, is said to the same technician only once it has failed", async () => {
    const fail = await signedOutAsItGoes();
    on("today", RAVI);
    await wait(0);
    expect(sheets()).toHaveLength(0);
    fail();
    await wait();
    expect(said()).toBe(NOT_SENT);
  });
});
