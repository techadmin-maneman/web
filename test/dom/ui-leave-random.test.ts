// A drawer, a step further in and the form that adds in it (packages/ui/DrawerStep.tsx, packages/ui/leave-first.tsx) in
// random orders of what a person may do, at a phone and at a desk: what is typed is never lost without a question, the
// question is asked once, and the browser's history is left as it was found.

import { MEDIA } from "@maneman/brand/breakpoints";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AddForm } from "../../packages/ui/AddForm.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DrawerStep } from "../../packages/ui/DrawerStep.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { afterSheets } from "../../packages/ui/sheetHistory.ts";
import { CLOSE, DISMISS, LEAVING } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const SEEDS = 12;
const STEPS = 60;
const OPENER = "Add an alert";
const ADD = "Add alert";

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

type Answer = { ok: true; body: null } | { ok: false; code: string };
let answer: ((given: Answer) => void) | null = null;

function Record({ onClose }: { readonly onClose: () => void }) {
  const [isAdding, setIsAdding] = useState(false);
  const back = () => {
    setIsAdding(false);
  };
  const form = createElement(AddForm<null>, {
    title: "An alert",
    words: { add: ADD },
    errors: {},
    boxes: [],
    send: () =>
      new Promise<Answer>((given) => {
        answer = given;
      }),
    onAdded: back,
    onCancel: back,
    children: createElement("input", { "aria-label": "Name" }),
  });
  const opener = createElement(
    "button",
    {
      type: "button",
      onClick: () => {
        setIsAdding(true);
      },
    },
    OPENER,
  );
  const step = isAdding && createElement(DrawerStep, { title: "Alert", onBack: back, children: form });
  return createElement(Drawer, { title: "Arif K.", onClose, children: createElement("div", null, opener, step) });
}

let page: HTMLElement;
let root: Root;
let isOpen = false;
const draw = () => {
  isOpen = true;
  act(() => {
    root.render(
      createElement(
        QuestionPlace,
        { value: QuestionDrawer },
        createElement(Record, {
          onClose: () => {
            isOpen = false;
            root.render(null);
          },
        }),
      ),
    );
  });
};
/** The history once what has been asked of it is done: a sheet's entry goes a turn after the sheet, and a page's Back after that. */
async function historyDone() {
  await new Promise((done) => setTimeout(done, 1));
  await new Promise<void>((done) => {
    afterSheets(done);
  });
}
const settle = () =>
  act(async () => {
    await historyDone();
    await historyDone();
    await historyDone();
  });
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  answer = null;
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await settle();
  page.remove();
  vi.unstubAllGlobals();
});

const seen = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name && each.closest("[hidden]") === null,
  );
const box = () => document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
const press = (name: string) => () => {
  const at = seen(name);
  if (at === undefined) throw new Error(`no ${name}`);
  act(() => {
    at.click();
  });
};
const type = (words: string) => () => {
  const at = box();
  if (at === null) throw new Error("no box");
  act(() => {
    at.focus();
    at.value = words;
    at.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const escape = () => {
  act(() => {
    document.querySelector("dialog")?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
};
const pageBack = () =>
  act(async () => {
    const stepped = new Promise((heard) => {
      window.addEventListener("popstate", heard, { once: true });
    });
    window.history.back();
    await stepped;
  });
const answered = (given: Answer) => () =>
  act(async () => {
    answer?.(given);
    await Promise.resolve();
  });

/** What a person would say of it: where they are, what they have typed, and what they asked to do that waits on a question. */
interface World {
  readonly at: "drawer" | "step" | "gone";
  /** What the box holds; null until something is typed. */
  readonly typed: string | null;
  readonly asked: Way | null;
  readonly isSending: boolean;
  /** Whether the page itself was left. */
  readonly hasLeft: boolean;
}
type Way = "cancel" | "back" | "cross" | "escape" | "page back";
const DRAWER: World = { at: "drawer", typed: null, asked: null, isSending: false, hasLeft: false };

const WAYS: Readonly<Record<Way, () => unknown>> = {
  cancel: press(DISMISS.cancel),
  back: press(DISMISS.back),
  cross: press(CLOSE),
  escape,
  "page back": pageBack,
};

/** Where a way out leads once nothing holds it. */
function gone(now: World, way: Way, isPhone: boolean): World {
  const isOneStep = way === "cancel" || way === "back" || (way === "page back" && isPhone);
  if (now.at === "step" && isOneStep) return DRAWER;
  return { ...DRAWER, at: "gone", hasLeft: way === "page back" && !isPhone };
}

/** All that can be done as things stand, each with what is done to the page and what is so after it. */
function choices(now: World, isPhone: boolean, words: string): [string, () => unknown, World][] {
  const leave = (way: Way): [string, () => unknown, World] => {
    const after = () => {
      if (now.isSending) return now;
      if (now.asked !== null) return { ...now, asked: null };
      return now.typed === null ? gone(now, way, isPhone) : { ...now, asked: way };
    };
    return [way, WAYS[way], after()];
  };
  // A desk's Back leaves the page where nothing in the drawer keeps an entry for it.
  const pageBacks: Way[] = isPhone || now.typed !== null ? ["page back"] : [];
  if (now.at === "drawer")
    return [
      ["open", press(OPENER), { ...now, at: "step" }],
      ...(["cross", "escape", ...pageBacks] as const).map(leave),
    ];
  if (now.isSending)
    return [
      ["added", answered({ ok: true, body: null }), DRAWER],
      ["refused", answered({ ok: false, code: "unreachable" }), { ...now, isSending: false }],
      ...(["escape", ...pageBacks] as const).map(leave),
    ];
  if (now.asked !== null)
    return [
      ["leave", press(LEAVING.yes), gone(now, now.asked, isPhone)],
      ["keep", press(LEAVING.no), { ...now, asked: null }],
      ...(["back", "cross", "escape", ...pageBacks] as const).map(leave),
    ];
  return [
    ["type", type(words), { ...now, typed: words }],
    ["empty", type(""), { ...now, typed: "" }],
    ["send", press(ADD), { ...now, isSending: true }],
    ...(["cancel", "back", "cross", "escape", ...pageBacks] as const).map(leave),
  ];
}

/** The page told as a person sees it. */
function told(isPhone: boolean) {
  const question = document.querySelector("[data-question] h3")?.textContent ?? null;
  const state = window.history.state as { at?: string; sheet?: number } | null;
  return {
    at: isOpen ? (box() === null ? "drawer" : "step") : "gone",
    box: box()?.value ?? null,
    question,
    adds: seen(ADD) !== undefined,
    opener: seen(OPENER) !== undefined,
    keepsAnEntry: state?.sheet !== undefined,
    page: state?.sheet === undefined ? (state?.at ?? null) : null,
    isPhone,
  };
}
function expected(now: World, isPhone: boolean): ReturnType<typeof told> {
  const keepsAnEntry = now.at !== "gone" && (isPhone || now.typed !== null);
  return {
    at: now.at,
    box: now.at === "step" ? (now.typed ?? "") : null,
    question: now.asked === null ? null : LEAVING.asks.adding,
    adds: now.at === "step" && now.asked === null,
    opener: now.at === "drawer",
    keepsAnEntry,
    page: keepsAnEntry ? null : now.hasLeft ? "before" : "page",
    isPhone,
  };
}

it.each(["phone", "desk"].flatMap((where) => Array.from({ length: SEEDS }, (_, seed) => [where, seed + 1] as const)))(
  "loses nothing typed without asking, at a %s, seed %i",
  async (where, seed) => {
    const isPhone = where === "phone";
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: isPhone && query === MEDIA.phone,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const next = numbers(seed);
    const done: string[] = [];
    let now: World = { ...DRAWER, at: "gone" };
    for (let step = 0; step < STEPS; step += 1) {
      if (now.at === "gone") {
        window.history.pushState({ at: "before" }, "");
        window.history.pushState({ at: "page" }, "");
        now = DRAWER;
        done.push("| drawer");
        draw();
        await settle();
      }
      const all = choices(now, isPhone, `Nickel ${String(step)}`);
      const chosen = all[Math.floor(next() * all.length)];
      if (chosen === undefined) throw new Error("nothing to do");
      const [name, act_, after] = chosen;
      done.push(name);
      await act_();
      await settle();
      expect(told(isPhone), done.join(", ")).toEqual(expected(after, isPhone));
      now = after;
    }
  },
);
