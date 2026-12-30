// Settings · Calls · Kinds of call (apps/ops/src/call-kinds/): what each kind waits for, and one added from the page's
// head. Every name is made up but the five that come ready.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KindPage } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import { KindsScreen } from "../../apps/ops/src/call-kinds/KindsScreen.tsx";
import { AddKind } from "../../apps/ops/src/call-kinds/AddKind.tsx";
import { linesToRead, type Part } from "../../apps/ops/src/call-kinds/changed-lines.ts";
import type { Kind, KindList } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import { BarPlace } from "../../packages/ui/bar-place.ts";
import { UnderForm } from "../../packages/ui/form-bar.tsx";
import { CLOSE } from "../../packages/ui/words.ts";
import { changesBetween, newKind, type CallKindShape } from "../../src/policy/call-kinds.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { NOT_TRIED } from "./kind-not-tried.ts";
import { answered } from "./render-hook.ts";

type Listed = KindList["kinds"][number];
const kind = (id: string, name: string, changes: Partial<Listed> = {}): Listed => ({
  ...{
    id,
    name,
    team: "care",
    retired: false,
    approved: false,
    changed: true,
    missing: [],
    agent: null,
    last_test: null,
  },
  ...changes,
});
const LIST: KindList = {
  teams: ["growth"],
  kinds: [
    kind("demo_booking", "Demo booking", {
      last_test: { score: 92, at: "2026-12-20T10:00:00.000Z" },
      team: "growth",
      approved: true,
    }),
    kind("visit_reminder", "Visit reminder", { approved: true, changed: false }),
    kind("service_due", "Service due", { missing: ["brief", "voice"] }),
    kind("calls_to_us", "Calls to us", { missing: ["opening_hi"] }),
    kind("kind_old", "Festival greeting", { retired: true, missing: ["brief"] }),
  ],
};

let page: HTMLDivElement;
let root: Root;
let sent: unknown[];
let isLost: boolean;
/** Answers a write as something other than the API would, with no code. */
let isCodeless: boolean;
/** How many times the list was read. */
let reads: number;
// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-21T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  openDialogsAsJsdomCan();
  [sent, isLost, isCodeless, reads] = [[], false, false, 0];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/whoami")) return Promise.reject(new TypeError("not asked here"));
      if (url.endsWith("/tries")) return Promise.resolve(Response.json(NOT_TRIED));
      if (init?.method !== "POST") {
        reads += 1;
        return Promise.resolve(Response.json(LIST));
      }
      sent.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
      if (isCodeless) return Promise.resolve(notTheApi());
      if (isLost) return Promise.reject(new TypeError("the answer was lost"));
      const error = { code: "invalid_request", request_id: "r-1", fields: ["name.twice"] };
      return Promise.resolve(Response.json({ error }, { status: 400 }));
    }),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const typeName = (name: string) => {
  act(() => {
    const box = document.querySelector("input");
    if (box === null) throw new Error("no name box");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, name);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const pressNamed = (name: string) => {
  act(() => {
    const named = [...document.querySelectorAll("button")].filter(
      (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
    );
    const last = named.at(-1);
    if (last === undefined) throw new Error(`no button "${name}"`);
    last.click();
  });
};

describe("the kinds of call", () => {
  it("each tell their team, whether calls go by them, and the one thing they wait for", async () => {
    act(() => {
      root.render(createElement(KindsScreen));
    });
    await answered();
    const rows = [...page.querySelectorAll("tbody tr")].map((row) =>
      [...row.querySelectorAll("a, [class*=secondary], td")].map((each) => each.textContent.replaceAll("\u00a0", " ")),
    );
    expect(rows).toEqual([
      ["Demo booking", "Growth", "92, 20 Dec", copy.toApprove],
      ["Visit reminder", "Care", copy.lastTest.none, ""],
      ["Service due", "Care", "", copy.toDo.brief],
      ["Calls to us", "Care", "", copy.toDo.opening_hi],
      ["Festival greeting", "Care", "", ""],
    ]);
    expect(page.textContent).toContain(copy.status.retired);
    expect(page.querySelector("tbody a")?.getAttribute("href")).toBe("/settings/kinds-of-call/demo_booking");
  });

  it("are added for a team the person manages alone, and a name taken is said at its box", async () => {
    const onAdded = vi.fn();
    act(() => {
      root.render(createElement(AddKind, { list: LIST, onAdded, onClose: () => undefined }));
    });
    const [team, from] = document.querySelectorAll("select");
    expect([...(team?.options ?? [])].map(({ value }) => value)).toEqual(["growth"]);
    expect(from?.options).toHaveLength(LIST.kinds.length + 1);
    typeName(" Service due ");
    act(() => {
      document.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
    });
    await answered();
    expect(sent).toEqual([{ name: "Service due", team: "growth", copy_from: null }]);
    expect(document.body.textContent).toContain(copy.errors.twice);
    expect(onAdded).not.toHaveBeenCalled();

    // The kind may have been added, so it is not said to have failed.
    isLost = true;
    act(() => {
      document.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
    });
    await answered();
    expect(document.body.textContent).toContain(UNCONFIRMED);
  });

  it.each(["never came", "had no code of ours"])(
    "may be there though the answer to adding one %s: it says to check, and the list is read again after",
    async (how) => {
      const show = (isAdding: boolean) => {
        const list = createElement(KindsScreen, { key: "list" });
        const given = { list: LIST, onAdded: () => undefined, onClose: () => undefined };
        act(() => {
          root.render(isAdding ? [list, createElement(AddKind, { key: "add", ...given })] : [list]);
        });
      };
      show(true);
      await answered();
      typeName("Winter offer");
      [isLost, isCodeless] = [how === "never came", how !== "never came"];
      pressNamed(copy.add);
      await answered();
      expect(document.body.textContent).toContain(UNCONFIRMED);
      expect(reads).toBe(1);
      show(false);
      await vi.waitFor(async () => {
        await answered();
        expect(reads).toBe(2);
      });
    },
  );

  it.each(["Cancel", CLOSE])(
    "are not left half added by %s unasked, and nothing is asked with nothing typed",
    (leave) => {
      const onClose = vi.fn();
      act(() => {
        root.render(createElement(AddKind, { list: LIST, onAdded: () => undefined, onClose }));
      });
      pressNamed(leave);
      expect(onClose).toHaveBeenCalledOnce();

      typeName("Winter offer");
      pressNamed(leave);
      expect(onClose).toHaveBeenCalledOnce();
      expect(document.body.textContent).toContain(said.unsaved.body(["name"]));
      pressNamed(said.unsaved.no);
      expect(document.querySelector("input")?.value).toBe("Winter offer");
      pressNamed(leave);
      pressNamed(said.unsaved.yes);
      expect(onClose).toHaveBeenCalledTimes(2);
    },
  );

  it("mark what is new in their words, and show those on calls now beside them", () => {
    const by = { by: "asha@team.test", at: "2026-12-20T05:30:00.000Z" };
    const HISTORY: Kind["history"] = [
      { version: 2, approved: by, changes: [{ part: "brief" }, { part: "finds", name: "Wants a demo", how: "added" }] },
      { version: 1, approved: by, changes: null },
    ];
    const held = (version: number, brief: string, isApproved: boolean) => ({
      ...{ version, set: by, approved: isApproved ? by : null },
      shape: { ...newKind("growth"), opening_en: "Hello {{1}}.", brief },
    });
    const kind: Kind = {
      ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
      ...{
        used_by: [],
        held_by: [],
        files: [],
        too_long: null,
        agent: null,
        history: HISTORY,
        revision: "11111111-1111-4111-8111-111111111111",
      },
      live: held(1, "Ask one thing.", true),
      draft: held(2, "Ask one thing. Then stop.", false),
    };
    act(() => {
      root.render(createElement(KindPage, { kind, onKind: () => undefined, rereadKind: () => Promise.resolve() }));
    });
    expect([...page.querySelectorAll("[class*=words] p")].map((each) => each.textContent)).toEqual([
      "Hello {first name}.",
      copy.notWritten,
      "Ask one thing. Then stop.",
    ]);
    expect([...page.querySelectorAll("ins")].map((each) => each.textContent)).toEqual([" Then stop."]);
    expect(page.textContent).toContain(`${copy.scorecard.low}${copy.lowBelow(70)}`);
    expect([...page.querySelectorAll("li")].map((each) => each.textContent)).toEqual([
      `Asha, 20 Dec${copy.parts.brief}\n${copy.parts.finds}: Wants a demo`,
      `Asha, 20 Dec${copy.history.first}${copy.history.use}`,
    ]);
    const now = [...page.querySelectorAll<HTMLElement>("button, input")].find(
      (each) => (each.closest("label") ?? each).textContent === copy.versions.now,
    );
    act(() => {
      now?.click();
    });
    expect(page.querySelectorAll("ins")).toHaveLength(0);
    expect(page.textContent).not.toContain("Then stop.");

    // Short of a full desk, a tab at a time.
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...{
        matches: query === MEDIA.belowDesk,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    }));
    act(() => {
      root.render(
        createElement(KindPage, { key: "narrow", kind, onKind: () => undefined, rereadKind: () => Promise.resolve() }),
      );
    });
    expect(page.textContent).not.toContain(copy.scorecard.title);
    act(() => {
      [...page.querySelectorAll("button")].find((each) => each.textContent === copy.tabs.finds)?.click();
    });
    expect(page.textContent).toContain(copy.scorecard.title);
    expect(page.textContent).not.toContain(copy.latestTest);

    // On a phone its buttons are the screen's foot, though a form's on these pages would be under the form.
    vi.stubGlobal("matchMedia", () => ({
      ...{ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined },
    }));
    const onPhone = { key: "phone", kind, onKind: () => undefined, rereadKind: () => Promise.resolve() };
    act(() => {
      root.render(createElement(BarPlace, { value: UnderForm }, createElement(KindPage, onPhone)));
    });
    const foot = [...page.querySelectorAll("[data-page-foot] button")].map((each) => each.textContent);
    expect(foot).toContain(copy.approve.button);
    expect(page.querySelector("[data-panel-foot]")).toBeNull();
  });
});

describe("a part its approval says is changed", () => {
  const before: CallKindShape = {
    ...newKind("growth"),
    brief: "Ask one thing.\n\nEnd kindly.",
    never: ["Said a price", "Claimed a cure"],
    scorecard: [{ key: "facts", question: "Were its facts right?", yes_when: "All it said is in its brief" }],
  };
  it.each<[string, Part, Partial<CallKindShape>, string]>([
    ["in the order of its rules", "never", { never: ["Claimed a cure", "Said a price"] }, "Claimed a cure"],
    ["by a blank line", "brief", { brief: "Ask one thing.\n\n\nEnd kindly." }, "End kindly."],
    [
      "by a word moved from one box to the next",
      "scorecard",
      { scorecard: [{ key: "facts", question: "Were its facts", yes_when: "right? All it said is in its brief" }] },
      "Were its facts right?",
    ],
    ["in what it may book", "books", { books: "both" }, "Books and moves"],
  ])("%s alone is shown whole, never as nothing", (_, part, change, words) => {
    const now = { ...before, ...change };
    expect(changesBetween(before, now)).toHaveLength(1);
    expect(
      linesToRead(part, { before, now, files: [] })
        .flat()
        .map((mark) => mark.words)
        .join(" "),
    ).toContain(words);
  });
});
