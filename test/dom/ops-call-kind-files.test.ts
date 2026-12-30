// The library files on a kind of call's page (apps/ops/src/call-kinds/KindFiles.tsx): picked in its drawer, and what
// holds a kind back for one of them. Every person and word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import type { Kind, Shape } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { newKind } from "../../src/policy/call-kinds.ts";
import { contractChecked } from "./contract-fetch.ts";
import { triesFor } from "./kind-not-tried.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const ASHA = "asha@team.test";
const ROHIT = "rohit@team.test";
const NOW = "2026-12-20T11:02:00.000Z";
const did = (by: string) => ({ by, at: NOW });
const WHOAMI = {
  ...{ signed_in_as: ASHA, sign_out: null, cities: [], every_city: true },
  staff: { enforced: false, listed: true, roles: [], may_call: ["GET /api/flows", "GET /api/library"] },
};
const LIVE: Shape = {
  ...newKind("growth"),
  ...{ opening_en: "Hello {{1}}.", opening_hi: "नमस्ते {{1}}, कैसे हैं आप?", voice: "asha", brief: "Ask one thing." },
};
const DRAFT: Shape = { ...LIVE, brief: "Ask one thing. Say the day back." };

const fileOf = (name: string, role: "knowledge" | "prices" | "script" | "tone", changes: object = {}) => ({
  ...{ id: `library_${name.toLowerCase()}`, name, role, own: false, retired: false },
  ...changes,
});
const OWN = fileOf("Mane Man", "knowledge", { id: "mane_man", own: true });
const [TONE, HINTS, OLD] = [
  fileOf("Tone", "tone"),
  fileOf("Hints", "script"),
  fileOf("Old", "script", { retired: true }),
];

let nth = 0;
const revision = () => `11111111-1111-4111-8111-${String((nth += 1)).padStart(12, "0")}`;
const version = (number: number, shape: Shape, set: string, approved: string | null) => ({
  ...{ version: number, shape, set: did(set), approved: approved === null ? null : did(approved) },
});
function kindOf(changes: Partial<Kind> = {}): Kind {
  return {
    ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
    ...{ used_by: [], held_by: [], history: [], revision: revision() },
    ...{ files: [HINTS, OWN, OLD, TONE], too_long: null, agent: null },
    ...{ live: version(1, LIVE, ASHA, ASHA), draft: version(2, DRAFT, ASHA, null) },
    ...changes,
  };
}

/** The kind as the server has it. */
let kind: Kind;
let sent: Partial<Shape>[];
/** Runs before the next write is looked at, as somebody else's would. */
let first: (() => void) | null;
/** Refuses the writes by this. */
let refusal: { code: string; fields?: string[] } | null;

function write(changes: Partial<Shape>): Response {
  sent.push(changes);
  first?.();
  first = null;
  if (refusal !== null) return Response.json({ error: { ...refusal, request_id: "r-1" } }, { status: 400 });
  const shape = { ...(kind.draft ?? kind.live)?.shape, ...changes } as Shape;
  kind = { ...kind, draft: version(2, shape, ASHA, null), revision: revision() };
  return Response.json({ kind });
}

let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  [kind, sent, first, refusal] = [kindOf(), [], null, null];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      if (new URL(url, "https://ops.maneman.test").pathname === "/api/whoami") return Response.json(WHOAMI);
      if (new URL(url, "https://ops.maneman.test").pathname.endsWith("/tries")) return Response.json(triesFor(kind));
      if ((init?.method ?? "GET") === "GET") return Response.json({ kind });
      const body = typeof init?.body === "string" ? init.body : "{}";
      const { revision: _, ...changes } = JSON.parse(body) as Partial<Shape> & { revision: string };
      return write(changes);
    }),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let turn = 0; turn < 4; turn += 1) await answered();
};
async function open(): Promise<void> {
  act(() => {
    root.render(createElement(KindScreen, { kindId: kind.id }));
  });
  await settle();
}
/** The question asked over everything, else the drawer, else the page. */
const top = (): Element => [...document.querySelectorAll("dialog")].at(-1) ?? page;
const nameOf = (each: Element) => each.getAttribute("aria-label") ?? each.textContent;
const buttonIn = (within: Element, name: string) =>
  [...within.querySelectorAll("button")].find((each) => nameOf(each) === name);
async function press(name: string): Promise<void> {
  const button = buttonIn(top(), name);
  if (button === undefined) throw new Error(`no button called ${name}`);
  act(() => {
    button.click();
  });
  await settle();
}
function tick(name: string): void {
  const box = [...top().querySelectorAll("label")].find((each) => each.textContent === name)?.querySelector("input");
  if (box === null || box === undefined) throw new Error(`no box called ${name}`);
  act(() => {
    box.click();
  });
}
const alerts = () => [...document.querySelectorAll("[role=alert]")].map((each) => each.textContent);
const linksIn = (within: Element) =>
  [...within.querySelectorAll("a")].map((each) => [each.textContent, each.getAttribute("href")]);

/** The names a page's head is given are drawn by the frame, so its buttons are pressed here through a phone's foot. */
const onPhone = () => {
  vi.stubGlobal("matchMedia", () => ({
    ...{ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined },
  }));
};

describe("a change of a kind of call's library files", () => {
  it("sends those ticked, our own item always there, and one retired offered to nobody", async () => {
    await open();
    expect(page.textContent).toContain(`${copy.library.title}Mane Man, Tone`);
    await press(copy.library.title);
    const boxes = [...top().querySelectorAll<HTMLInputElement>("input")].map(({ checked, disabled, labels }) => [
      labels?.[0]?.textContent,
      checked,
      disabled,
    ]);
    expect(boxes).toEqual([
      ["Mane Man", true, true],
      ["Hints", false, false],
      ["Tone", true, true],
    ]);
    tick("Hints");
    await press(copy.save);
    expect(sent.map(({ library }) => library)).toEqual([["library_hints"]]);
    expect(page.textContent).toContain("Mane Man, Hints, Tone");
  });

  it("lets go of a brand tone file picked before every kind had it, which is then ticked for good", async () => {
    kind = kindOf({ draft: version(2, { ...DRAFT, library: [TONE.id] }, ASHA, null) });
    await open();
    await press(copy.library.title);
    const toneBox = () =>
      [...top().querySelectorAll<HTMLInputElement>("input")].find(({ labels }) => labels?.[0]?.textContent === "Tone");
    expect([toneBox()?.checked, toneBox()?.disabled]).toEqual([true, false]);
    tick("Tone");
    expect([toneBox()?.checked, toneBox()?.disabled]).toEqual([false, false]);
    await press(copy.save);
    expect(sent.map(({ library }) => library)).toEqual([[]]);
    expect(page.textContent).toContain("Mane Man, Tone");
    await press(copy.library.title);
    expect([toneBox()?.checked, toneBox()?.disabled]).toEqual([true, true]);
  });

  it("says where one was retired meanwhile, and shows what is left once it is opened again", async () => {
    await open();
    await press(copy.library.title);
    tick("Hints");
    refusal = { code: "invalid_request", fields: ["library"] };
    first = () => {
      kind = { ...kind, files: [OWN, TONE, { ...HINTS, retired: true }] };
    };
    await press(copy.save);
    expect(top().textContent).toContain(copy.changeErrors.library);
    await press("Cancel");
    await press(copy.library.title);
    expect([...top().querySelectorAll("label")].map((each) => each.textContent)).toEqual(["Mane Man", "Tone"]);
  });
});

describe("a kind of call held back by its library files", () => {
  beforeEach(onPhone);
  const inLibrary = ({ id }: { id: string }) => `/settings/library?item=${id}`;
  const nothing = () => undefined;

  it("is not approved while one is retired, each named with a link", async () => {
    kind = kindOf({ draft: version(2, { ...DRAFT, library: [OLD.id, TONE.id] }, ASHA, null) });
    await open();
    await press(copy.approve.button);
    expect(top().textContent).toContain(`Old${copy.approve.files(1)}`);
    expect(linksIn(top())).toEqual([["Old", inLibrary(OLD)]]);
    // The brand tone is on calls already, picked or not, so it is nothing new.
    const added = [...top().querySelectorAll("ins")].map((each) => each.textContent);
    expect(added).toContain("Old");
    expect(added).not.toContain("Tone");
    expect(buttonIn(top(), copy.approve.anyway)).toBeUndefined();
  });

  it("is not approved once they are too long together, by how much and the longest, told as it is pressed", async () => {
    kind = kindOf({ draft: version(2, { ...DRAFT, library: [HINTS.id, TONE.id] }, ASHA, null) });
    await open();
    await press(copy.approve.button);
    refusal = { code: "invalid_request", fields: ["library"] };
    first = () => {
      kind = { ...kind, too_long: { pages: 3, longest: { id: HINTS.id, name: HINTS.name } } };
    };
    await press(copy.approve.anyway);
    expect(top().textContent).toContain(`${copy.approve.tooLong(3)}Hints.`);
    expect(linksIn(top())).toEqual([["Hints", inLibrary(HINTS)]]);
    expect(buttonIn(top(), copy.approve.anyway)).toBeUndefined();
  });

  it("is not brought back while its calls would go by a retired one", async () => {
    kind = kindOf({ retired: did(ROHIT), live: version(1, { ...LIVE, library: [OLD.id] }, ASHA, ASHA), draft: null });
    const actions = page.appendChild(document.createElement("div"));
    const head = {
      ...{ setSub: nothing, setOver: nothing, setRecord: nothing, setHeading: nothing, setRecordHead: nothing },
      ...{ actions, aside: null },
    };
    root = createRoot(page.appendChild(document.createElement("div")));
    act(() => {
      root.render(createElement(PageHead.Provider, { value: head }, createElement(KindScreen, { kindId: kind.id })));
    });
    await settle();
    refusal = { code: "invalid_request", fields: ["library"] };
    await press(copy.restore.button);
    expect(alerts()).toEqual([`Old${copy.restore.files(1)}`]);
    expect(linksIn(page)).toContainEqual(["Old", inLibrary(OLD)]);
  });
});
