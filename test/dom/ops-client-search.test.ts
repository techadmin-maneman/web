// The search on Clients (apps/ops/src/clients/FindClientScreen.tsx): what stands in the list's place as it is asked,
// answered late or out of order, refused, shortened and cleared, case by case and in seeded runs against a plain telling of
// it. Nothing it finds here is anyone: each answer says no one matches the words it was for. A failure names its seed.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FindClientScreen } from "../../apps/ops/src/clients/FindClientScreen.tsx";
import { clients } from "../../apps/ops/src/content.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { keptSearch, rememberClient } from "../../apps/ops/src/lib/client-search.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { states, withoutRetry } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const copy = clients.find;

let page: HTMLElement;
let root: Root;
/** Each search as it was asked, answered when the test says. */
let asked: {
  text: string;
  reply: (as: "found" | "failed" | "refused") => void;
  none: () => Promise<void>;
  fail: (code?: string, status?: number) => Promise<void>;
  /** The request never reaches the server. */
  lose: () => Promise<void>;
  some: (more: boolean) => Promise<void>;
}[];

const acted = (what: () => void) =>
  act(async () => {
    what();
    await answered();
  });

/** Made up. */
const SOMEONE = {
  ...{ id: "11111111-1111-4111-8111-111111111119", name: "Tarun Anand", mobile: "+919810005519", second_number: null },
  ...{ stage: "active", city: "Gurgaon", next_visit: null, under_way: false, not_a_client: false },
  ...{ in_clients: true, same_address: false },
};

function answer(url: string, init?: RequestInit): Response | Promise<Response> {
  const { pathname } = new URL(url, "https://ops.maneman.test");
  if (pathname !== "/api/clients/find")
    return Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });
  return new Promise((resolve, reject) => {
    const none = () => {
      resolve(Response.json({ clients: [], more: false }));
    };
    const fail = (code = "unavailable", status = 503) => {
      resolve(Response.json({ error: { code, request_id: "r-2" } }, { status }));
    };
    asked.push({
      text: (JSON.parse(init?.body as string) as { text: string }).text,
      reply: (as) => {
        if (as === "found") none();
        else if (as === "failed") fail();
        else fail("not_permitted", 403);
      },
      none: () => acted(none),
      lose: () =>
        acted(() => {
          reject(new TypeError("Failed to fetch"));
        }),
      some: (more) =>
        acted(() => {
          resolve(Response.json({ clients: [SOMEONE], more }));
        }),
      fail: (code, status) =>
        acted(() => {
          fail(code, status);
        }),
    });
  });
}

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  asked = [];
  window.history.replaceState(null, "", "/clients");
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal("fetch", contractChecked("ops", answer));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  await acted(() => {
    root.render(createElement(FindClientScreen));
  });
});

afterEach(async () => {
  // A search left unanswered would be joined by the next test's of the same words.
  for (const each of asked) await each.none();
  act(() => {
    root.unmount();
  });
  forgetKept();
  page.remove();
  vi.unstubAllGlobals();
});

const box = (): HTMLInputElement => {
  const drawn = page.querySelector<HTMLInputElement>("form input");
  if (drawn === null) throw new Error("the search is not drawn");
  return drawn;
};
const type = (words: string) =>
  acted(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), words);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
/** Until what was just asked, if anything, has gone out: well inside the pause in typing. */
const sent = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const enter = async () => {
  await acted(() => box().form?.requestSubmit());
  await sent();
};
/** Past the pause in typing that asks. */
const rest = () => act(() => new Promise((resolve) => setTimeout(resolve, 350)));
const plain = (words: string) => words.replaceAll("\u00a0", " ");
const says = (words: string) => plain(page.textContent).includes(plain(words));
/** The list is in its place: its views stand over it. */
const listed = () => page.querySelector('[role="radiogroup"]') !== null;
const again = () =>
  acted(() =>
    [...page.querySelectorAll("button")]
      .filter(({ textContent }) => textContent === states.retry)
      .at(-1)
      ?.click(),
  );
const texts = () => asked.map(({ text }) => text);

it("asks nothing and keeps the list for Enter on an empty box, or one of spaces", async () => {
  await enter();
  await type("  ");
  await enter();
  expect([texts(), listed(), says(copy.errors.invalid_request)]).toEqual([[], true, false]);
});

it("says too little is typed in the list's place, until the box is cleared", async () => {
  await type("s");
  await enter();
  expect([texts(), listed(), says(copy.errors.invalid_request)]).toEqual([[], false, true]);
  await type("");
  expect([listed(), says(copy.errors.invalid_request)]).toEqual([true, false]);
});

it("asks once for Enter inside the pause", async () => {
  await type("suri");
  await enter();
  await rest();
  expect(texts()).toEqual(["suri"]);
});

it("goes back to the list where a failed search is shortened, and asks the same words again typed again", async () => {
  await type("suri");
  await enter();
  await asked[0]?.fail();
  expect(listed()).toBe(false);
  await type("s");
  expect(listed()).toBe(true);
  await type("suri");
  await rest();
  expect(texts()).toEqual(["suri", "suri"]);
});

it("keeps the list away while other words are asked after a failure", async () => {
  await type("suri");
  await enter();
  await asked[0]?.fail();
  await type("anand");
  await rest();
  expect([texts(), listed()]).toEqual([["suri", "anand"], false]);
  await asked[1]?.none();
  expect(says(copy.none("anand"))).toBe(true);
});

it("asks once for the same words entered twice, and hears no earlier answer after later words", async () => {
  await type("suri");
  await enter();
  await enter();
  expect(texts()).toEqual(["suri"]);
  await type("anand");
  await enter();
  await asked[1]?.none();
  await asked[0]?.fail();
  expect([texts(), says(copy.none("anand"))]).toEqual([["suri", "anand"], true]);
});

it("drops an answer, or a failure, that comes once the box is cleared", async () => {
  await type("suri");
  await enter();
  await type("");
  await asked[0]?.none();
  expect([listed(), says(copy.none("suri"))]).toEqual([true, false]);
  await type("suri");
  await enter();
  await type("");
  await asked[1]?.fail();
  expect(listed()).toBe(true);
});

it("asks the words that failed again by Try again, and offers none where the search is not theirs to make", async () => {
  await type("suri");
  await enter();
  await asked[0]?.fail();
  await again();
  await sent();
  expect([texts(), listed()]).toEqual([["suri", "suri"], false]);
  await asked[1]?.fail("not_permitted", 403);
  expect([says(copy.errors.not_permitted), listed()]).toEqual([true, false]);
  await again();
  await sent();
  expect(texts()).toHaveLength(2);
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type Stands = "list" | "waiting" | "found" | "failed" | "refused" | "short";
const reached = new Set<Stands>();

/** The search as a person would tell it: what is typed, what was asked last, and what stands in the list's place. */
function told() {
  let typed = "";
  let words = "";
  let stands: Stands = "list";
  /** What the answer was for. */
  let of = "";
  let due = false;
  /** The call whose answer is waited for, and every call out, by its words: the same words share one. */
  let awaits = -1;
  const out = new Map<string, number>();
  const texts: string[] = [];
  const canAsk = (each: string) => each.length > 1;
  const ask = (each: string) => {
    words = each;
    if (stands !== "list") stands = "waiting";
    awaits = out.get(each) ?? texts.push(each) - 1;
    out.set(each, awaits);
  };
  return {
    texts,
    out,
    stands: () => stands,
    of: () => of,
    type(each: string) {
      if (each === typed) return;
      typed = each;
      const asks = each.trim();
      due = canAsk(asks) && asks !== words;
      if (canAsk(asks)) return;
      words = "";
      awaits = -1;
      if (asks === "" || stands !== "found") stands = "list";
    },
    enter() {
      if (canAsk(typed.trim())) ask(typed.trim());
      else if (typed.trim() !== "") stands = "short";
    },
    rest() {
      if (due && typed.trim() !== words) ask(typed.trim());
      due = false;
    },
    again() {
      if (stands === "failed") ask(of);
    },
    answer(each: string, as: "found" | "failed" | "refused") {
      const call = out.get(each);
      out.delete(each);
      if (call !== awaits) return;
      awaits = -1;
      stands = as;
      of = each;
    },
  };
}

const SAID: Readonly<Record<Exclude<Stands, "list" | "waiting">, (words: string) => string>> = {
  found: (words) => copy.none(words),
  failed: () => withoutRetry(copy.errors.unknown, states.retry),
  refused: () => copy.errors.not_permitted,
  short: () => copy.errors.invalid_request,
};
const TYPED = ["", " ", "s", "suri", "suri ", "anand", "98100"];

it.each(Array.from({ length: 120 }, (_, nth) => nth + 1))("shows only what was asked last, seed %i", async (seed) => {
  const next = numbers(seed);
  const one = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)] as T;
  const did: string[] = [];
  const model = told();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  /** What was done reaches the page, and `ms` go by. */
  const settle = (what: () => void, ms = 0) =>
    act(async () => {
      what();
      for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    });
  const steps: Readonly<Record<string, () => Promise<void>>> = {
    type: async () => {
      const words = one(TYPED);
      did.push(`type "${words}"`);
      model.type(words);
      await settle(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), words);
        box().dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
    enter: async () => {
      model.enter();
      await settle(() => box().form?.requestSubmit());
    },
    rest: async () => {
      model.rest();
      await settle(() => undefined, 300);
    },
    again: async () => {
      if (model.stands() !== "failed") return;
      model.again();
      await settle(() => {
        [...page.querySelectorAll("button")].find(({ textContent }) => textContent === states.retry)?.click();
      });
    },
    answer: async () => {
      if (model.out.size === 0) return;
      const [words, call] = one([...model.out]);
      const as = one(["found", "failed", "refused"] as const);
      did.push(`"${words}" ${as}`);
      model.answer(words, as);
      const { reply } = asked[call] ?? {};
      await settle(() => reply?.(as));
    },
  };
  try {
    for (let step = 0; step < 24; step += 1) {
      const name = one(["type", "type", "enter", "rest", "rest", "again", "answer", "answer"]);
      did.push(name);
      await steps[name]?.();
      const stands = model.stands();
      reached.add(stands);
      const why = did.join("; ");
      expect(texts(), why).toEqual(model.texts);
      expect(listed(), why).toBe(stands === "list");
      if (stands === "list") continue;
      const said = Object.entries(SAID).filter(([, words]) => says(words(model.of())));
      expect(
        said.map(([each]) => each),
        why,
      ).toEqual(stands === "waiting" ? [] : [stands]);
      const canAskAgain = [...page.querySelectorAll("button")].some(({ textContent }) => textContent === states.retry);
      expect(canAskAgain, why).toBe(stands === "failed");
    }
  } finally {
    vi.useRealTimers();
  }
});

it("says a search that got no answer is offline, never that it may have gone through, and asks it again", async () => {
  await type("tarun");
  await enter();
  await asked[0]?.lose();
  expect([says(withoutRetry(copy.errors.offline, states.retry)), says(UNCONFIRMED)]).toEqual([true, false]);
  await again();
  expect(asked.map(({ text }) => text)).toEqual(["tarun", "tarun"]);
});

it("takes no more than the server does", () => {
  expect(box().maxLength).toBe(60);
});

it.each([
  [
    "how many were found, and that there are more",
    (search: (typeof asked)[number]) => search.some(true),
    `${clients.list.sub(1, null)}. ${copy.more}`,
  ],
  ["how many were found", (search: (typeof asked)[number]) => search.some(false), clients.list.sub(1, null)],
  ["that there was no match", (search: (typeof asked)[number]) => search.none(), copy.none("tarun")],
])("reads out %s, in its one line alone, there before the answer", async (_what, reply, line) => {
  await type("tarun");
  await enter();
  const stood = [...page.querySelectorAll('[role="status"]')];
  const [search] = asked;
  if (search !== undefined) await reply(search);
  const said = [...page.querySelectorAll('[role="status"]')].filter(({ textContent }) => textContent !== "");
  expect(said.map(({ textContent }) => plain(textContent))).toEqual([plain(line)]);
  expect(stood).toContain(said[0]);
});

it("keeps nothing in the history entry once cleared, nor of an answer that comes after the page is left", async () => {
  await type("tarun");
  await enter();
  await asked[0]?.some(false);
  expect(keptSearch()?.text).toBe("tarun");
  await type("");
  expect(keptSearch()).toBeNull();
  await type("anand");
  await enter();
  await acted(() => {
    root.render(null);
  });
  await asked[1]?.some(false);
  expect(keptSearch()).toBeNull();
});

it("shows the clients opened lately only while the box is empty", async () => {
  rememberClient({ id: SOMEONE.id, name: SOMEONE.name, stage: "active", inClients: true });
  await acted(() => {
    root.render(null);
  });
  await acted(() => {
    root.render(createElement(FindClientScreen));
  });
  expect(says(copy.recent)).toBe(true);
  await type("t");
  expect(says(copy.recent)).toBe(false);
  sessionStorage.clear();
});

it("came to every state in those runs", () => {
  expect([...reached].sort()).toEqual(["failed", "found", "list", "refused", "short", "waiting"]);
});
