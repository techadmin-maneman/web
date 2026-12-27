// What a page is never loaded again, left or covered in the middle of (packages/web-kit/mid-act.ts): each act of the one
// list against each thing that could break it off. A new version pressed for, taken by itself, or taken by another
// window; a part of the app a release removed; Access's sign-in; a tap on the phone's notification; and what is said.

import { act, createElement, Fragment, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lazyScreen } from "../../packages/ui/lazyScreen.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { hush, say, saidNow } from "../../packages/ui/say.ts";
import { UpdateReady } from "../../packages/ui/UpdateReady.tsx";
import { SAID, states } from "../../packages/ui/words.ts";
import { signInAgain } from "../../packages/web-kit/access.ts";
import { createClient } from "../../packages/web-kit/api.ts";
import { loadOrReload } from "../../packages/web-kit/load-or-reload.ts";
import { answerTheWorker, begin, isFree, isPaying, onActs, type Act } from "../../packages/web-kit/mid-act.ts";
import { keepUpToDate, TAKE_OVER } from "../../packages/web-kit/sw-update.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";

const copy = { line: "A new version is ready.", action: "Load it" };

const reload = vi.fn();
const assign = vi.fn();
const taken = vi.fn();
const container = Object.assign(new EventTarget(), {
  controller: {},
  register: () => Promise.resolve(Object.assign(new EventTarget(), { waiting: { postMessage: taken }, update })),
});
const update = () => Promise.resolve();

let page: HTMLElement;
let root: Root;

const message = () => document.querySelector("[data-messages]")?.textContent ?? "";
const pass = (ms = 1000) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const under = (what: Act) => {
  let end: () => void = () => undefined;
  act(() => {
    end = begin(what);
  });
  return () => {
    act(end);
  };
};
const hide = () => {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
  Reflect.deleteProperty(document, "visibilityState");
};

/** A box of `kind` on the page with words typed in it; what this gives back takes its form off the page. */
function typing(kind: "input" | "textarea" | "search" = "textarea") {
  const box = document.createElement(kind === "search" ? "input" : kind);
  if (kind === "search") box.setAttribute("type", "search");
  document.body.append(box);
  box.value = "A little tight behind the left ear";
  act(() => {
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return box;
}

/** What the page answers a worker that asks whether it may be sent elsewhere. */
function mayLeave(): Promise<unknown> {
  return new Promise((resolve) => {
    const ports = [{ postMessage: resolve }];
    container.dispatchEvent(Object.assign(new Event("message"), { data: { kind: "mm-may-leave" }, ports }));
  });
}

beforeEach(async () => {
  vi.useFakeTimers();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("location", { href: "https://app.maneman.test/", pathname: "/", reload, assign });
  Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true });
  sessionStorage.clear();
  vi.clearAllMocks();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  await keepUpToDate();
  act(() => {
    root.render(
      createElement(Fragment, null, createElement(UpdateReady, { copy, resting: true }), createElement(Messages)),
    );
  });
});

afterEach(() => {
  act(() => {
    const said = saidNow();
    if (said !== null) hush(said);
    root.unmount();
  });
  document.body.replaceChildren();
  pass();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ACTS = ["paying", "sos", "camera", "signOff", "keeping", "sending"] as const satisfies readonly Act[];

/** Each act, and words typed, begun; what each gives back ends it. */
const BEGUN: readonly (readonly [string, () => () => void])[] = [
  ...ACTS.map((what) => [what, () => under(what)] as const),
  [
    "words typed",
    () => {
      const box = typing();
      return () => {
        box.remove();
      };
    },
  ],
];

describe.each(BEGUN)("in the middle of: %s", (what, begun) => {
  it("a new version pressed for is taken once it is done", () => {
    const load = [...document.querySelectorAll("button")].find((each) => each.textContent === copy.action);
    const end = begun();
    load?.click();
    pass();
    expect(taken).not.toHaveBeenCalled();
    end();
    pass();
    expect(taken).toHaveBeenCalledExactlyOnceWith(TAKE_OVER);
  });

  it("a new version is not taken by itself while the page is out of sight", () => {
    const end = begun();
    hide();
    expect(taken).not.toHaveBeenCalled();
    end();
    pass();
    hide();
    expect(taken).toHaveBeenCalled();
  });

  it("the page is not loaded again as another window takes the new version, until it is done", () => {
    const end = begun();
    container.dispatchEvent(new Event("controllerchange"));
    pass();
    expect(reload).not.toHaveBeenCalled();
    end();
    pass();
    expect(reload).toHaveBeenCalled();
  });

  it("a part that did not load says so, what is open stays, and the page loads again once it is done", async () => {
    const end = begun();
    const [unsaid, settled] = [vi.fn(), vi.fn()];
    const says = vi.fn((_again: () => void) => unsaid);
    void loadOrReload(() => Promise.reject(new TypeError("Failed to fetch")), says).then(settled, settled);
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).not.toHaveBeenCalled();
    expect(settled).not.toHaveBeenCalled();
    expect(says).toHaveBeenCalledTimes(1);
    end();
    pass();
    expect(unsaid).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it("a tap on a notification leaves the page as it is, but for a write that goes on without it", async () => {
    expect(await mayLeave()).toBe(true);
    const end = begun();
    expect(await mayLeave()).toBe(what === "sending");
    end();
    expect(await mayLeave()).toBe(true);
  });

  it("a new version is not offered, but beside what is over in a moment, and is again once it is done", () => {
    expect(message()).toContain(copy.line);
    const end = begun();
    pass();
    expect(message().includes(copy.line)).toBe(what === "sending" || what === "keeping");
    end();
    pass();
    expect(message()).toContain(copy.line);
  });
});

// Each order the two can begin and end in: the one still under way holds the page by itself.
describe.each([
  ["paying", "sos", "paying"],
  ["paying", "sos", "sos"],
  ["sos", "paying", "paying"],
  ["sos", "paying", "sos"],
] as const)("%s begun and then %s, with %s over first", (first, second, over) => {
  it("the page is held until both are over, and a message waits for the payment alone", async () => {
    const ends = { [first]: under(first), [second]: under(second) };
    act(() => {
      say({ words: "Not saved", tone: "failed" });
    });
    container.dispatchEvent(new Event("controllerchange"));
    pass();
    expect(message()).toBe("");
    ends[over]?.();
    pass();
    expect(isFree()).toBe(false);
    expect(await mayLeave()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(message().includes("Not saved")).toBe(over === "paying");
    ends[over === "paying" ? "sos" : "paying"]?.();
    pass();
    expect(await mayLeave()).toBe(true);
    expect(reload).toHaveBeenCalled();
    expect(message()).toContain("Not saved");
  });
});

it("a window another took the new version for waits until its sheet closes", () => {
  const sheet = document.createElement("dialog");
  sheet.setAttribute("open", "");
  document.body.append(sheet);
  container.dispatchEvent(new Event("controllerchange"));
  pass();
  expect(reload).not.toHaveBeenCalled();
  sheet.remove();
  pass();
  expect(reload).toHaveBeenCalled();
});

describe("over a payment", () => {
  it("nothing is drawn: what was said before is over, and what is said during it comes with its answer", () => {
    act(() => {
      say({ words: "Reminders on", undo: () => Promise.resolve(null) });
    });
    expect(message()).toContain("Reminders on");
    const end = under("paying");
    act(() => {
      say({ words: "Not saved", tone: "failed" });
    });
    pass();
    expect(message()).toBe("");
    end();
    expect(message()).toContain("Not saved");
  });

  it("the page is not sent through Access's sign-in", () => {
    const end = under("paying");
    signInAgain();
    pass();
    expect(assign).not.toHaveBeenCalled();
    end();
    pass();
    expect(assign).toHaveBeenCalledTimes(1);
  });
});

it("a new version sent away in the camera's place stays away", () => {
  act(() => {
    const said = saidNow();
    if (said !== null) hush(said);
  });
  under("camera")();
  pass();
  expect(message()).toBe("");
});

describe("words typed", () => {
  it("are over as the box is emptied, and a search's are never work to lose", () => {
    const box = typing("input");
    expect(isFree()).toBe(false);
    box.value = "";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    expect(isFree()).toBe(true);
    typing("search");
    expect(isFree()).toBe(true);
  });

  // Told first, the page is drawn again with the box as its form last knew it: the letter is gone, and never heard.
  it("are told of once their own form has heard them, and all the same where it lets nobody else hear", () => {
    const heard: string[] = [];
    const box = document.createElement("input");
    const form = document.createElement("form");
    form.append(box);
    document.body.append(form);
    form.addEventListener("input", (event) => {
      heard.push("form");
      if (box.value === "Asha") event.stopPropagation();
    });
    const stop = onActs(() => heard.push("page"));
    const type = (words: string) => {
      box.value = words;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    type("A");
    expect(heard).toEqual(["form", "page"]);
    type("");
    heard.length = 0;
    type("Asha");
    expect(isFree()).toBe(false);
    pass();
    expect(heard).toEqual(["form", "page"]);
    stop();
  });
});

it("every write is under way until it is answered, and a read is not", async () => {
  let answer: (response: Response) => void = () => undefined;
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => new Promise<Response>((resolve) => (answer = resolve))),
  );
  const client = createClient();
  const read = client.request("GET", "/api/me");
  expect(isFree()).toBe(true);
  answer(notTheApi());
  await read;
  const write = client.request("POST", "/api/visits/a/sign-off", { json: {} });
  expect(isFree()).toBe(false);
  answer(notTheApi());
  await write;
  expect(isFree()).toBe(true);
});

it("answers no other message, and counts two payments as two", () => {
  answerTheWorker();
  container.dispatchEvent(Object.assign(new Event("message"), { data: { kind: "mm-alerts" }, ports: [] }));
  const [first, second] = [under("paying"), under("paying")];
  first();
  first();
  expect(isPaying()).toBe(true);
  second();
  expect(isPaying()).toBe(false);
});

it.each(ACTS)("an act whose end never comes lets the page go all the same: %s", (what) => {
  under(what);
  expect(isFree()).toBe(false);
  pass(60 * 60_000);
  expect(isFree()).toBe(true);
});

it("a part tried again comes where it was asked for, its line gone, the words typed still there", async () => {
  const box = typing();
  let isThere = false;
  const Part = lazyScreen(() =>
    isThere ? Promise.resolve(() => "The part") : Promise.reject(new TypeError("Failed to fetch")),
  );
  act(() => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(Suspense, { fallback: null }, createElement(Part)),
        createElement(Messages),
      ),
    );
  });
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(message()).toContain(states.failed);
  // Said again once what was said over it has gone.
  act(() => {
    hush(say({ words: "Saved" }));
  });
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(message()).toContain(states.failed);
  isThere = true;
  const again = [...document.querySelectorAll("button")].find((each) => each.textContent === SAID.again);
  again?.click();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(page.textContent).toContain("The part");
  expect(message()).not.toContain(states.failed);
  expect(box.value).not.toBe("");
  expect(reload).not.toHaveBeenCalled();
});
