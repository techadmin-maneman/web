// A kind of call changed, approved and retired on its page (apps/ops/src/call-kinds/): what the page says where somebody
// else was first, an answer was lost, a flow holds it back or something is missing. Every person and word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import type { Kind, Shape } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { ANSWERS_OUR_LINE, newKind } from "../../src/policy/call-kinds.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const ASHA = "asha@team.test";
const ROHIT = "rohit@team.test";
const NOW = "2026-12-20T11:02:00.000Z";
const did = (by: string) => ({ by, at: NOW });
const WHOAMI = {
  signed_in_as: ASHA,
  sign_out: null,
  staff: {
    enforced: false,
    listed: true,
    roles: [],
    may_call: ["GET /api/flows", "GET /api/flows/{id}", "GET /api/library"],
  },
  cities: [],
  every_city: true,
};

const LIVE: Shape = {
  ...newKind("growth"),
  ...{ opening_en: "Hello {{1}}.", opening_hi: "नमस्ते {{1}}, कैसे हैं आप?", voice: "asha" },
  brief: "Ask one thing at a time.\n\nEnd the call kindly.",
  finds: [
    { key: "wants_demo", name: "Wants a demo", type: "yes_no" },
    { key: "holds_back", name: "What holds them back", type: "one_of", options: ["Time", "Family"] },
  ],
};
const DRAFT: Shape = {
  ...LIVE,
  brief: "Ask one thing at a time.\n\nEnd the call kindly. Say the day back.",
  finds: [...LIVE.finds, { key: "day", name: "Day that suits", type: "day" }],
};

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
    ...{ files: [HINTS, OWN, OLD, TONE], too_long: null },
    ...{ live: version(1, LIVE, ASHA, ASHA), draft: version(2, DRAFT, ASHA, null) },
    ...changes,
  };
}

/** The kind as the server has it; a write is refused where it was made over another revision. */
let kind: Kind;
let sent: { path: string; body: Record<string, unknown> }[];
/** Runs before the next write is looked at, as somebody else's would. */
let first: (() => void) | null;
/** Loses the answer to the next write, which was made. */
let isLost: boolean;
/** Refuses the next write by this, whatever it is. */
let refusal: { code: string; fields?: string[] } | null;

const refused = (code: string, fields?: string[]) =>
  Response.json(
    { error: { code, request_id: "r-1", ...(fields === undefined ? {} : { fields }) } },
    {
      status: code === "invalid_request" ? 400 : 409,
    },
  );

/** The key an answer is kept by: a new one is given none. */
const keyOf = ({ key }: { key: string | null }) => key ?? "added";

type Given = { revision?: string } & Partial<Shape>;
function write(path: string, given: Given): Response {
  first?.();
  first = null;
  const { revision: read, ...changes } = given;
  const act = path.split("/")[4] ?? "change";
  if (refusal !== null) return refused(refusal.code, refusal.fields);
  if (read !== undefined && read !== kind.revision) return refused("superseded");
  const newest = kind.draft ?? kind.live;
  if (newest === null) throw new Error("no version");
  if (act === "change") {
    const finds = changes.finds?.map((find) => ({ ...find, key: keyOf(find) }));
    const shape = { ...newest.shape, ...changes, ...(finds === undefined ? {} : { finds }) };
    kind = { ...kind, draft: version(2, shape, ASHA, null), revision: revision() };
  }
  if (act === "approve") kind = { ...kind, live: version(2, newest.shape, ASHA, ASHA), draft: null };
  if (act === "discard") kind = { ...kind, draft: null };
  if (act === "retire") kind = { ...kind, retired: did(ASHA) };
  if (act === "restore") kind = { ...kind, retired: null };
  if (act !== "change") kind = { ...kind, revision: revision() };
  return Response.json({ kind });
}

let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  kind = kindOf();
  [sent, first, isLost, refusal] = [[], null, false, null];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://ops.maneman.test").pathname;
      if (path === "/api/whoami") return Promise.resolve(Response.json(WHOAMI));
      if ((init?.method ?? "GET") === "GET") return Promise.resolve(Response.json({ kind }));
      const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Given;
      sent.push({ path, body });
      const answer = write(path, body);
      if (!isLost) return Promise.resolve(answer);
      isLost = false;
      return Promise.reject(new TypeError("the answer was lost"));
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
function type(value: string, at = 0): void {
  const box = top().querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")[at];
  if (box === undefined) throw new Error("no box to type in");
  act(() => {
    const kindOfBox = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(kindOfBox.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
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

/** Somebody else's change, saved as the reader's own is on its way. */
const rohitChanges = (changes: Partial<Shape>) => () => {
  const shape = { ...(kind.draft ?? kind.live)?.shape, ...changes } as Shape;
  kind = { ...kind, draft: version(2, shape, ROHIT, null), revision: revision() };
};
const rohitApproves = () => {
  kind = { ...kind, live: version(2, kind.draft?.shape ?? LIVE, ASHA, ROHIT), draft: null, revision: revision() };
};

describe("a kind of call's change", () => {
  it("is sent as typed, the first name by its place, and the page shows it", async () => {
    await open();
    await press(copy.changeLabel(copy.texts.opening_en));
    type("Hello {first name}, is this a good time?");
    await press(copy.save);
    expect(sent.map(({ body }) => body.opening_en)).toEqual(["Hello {{1}}, is this a good time?"]);
    expect(document.querySelector("dialog")).toBeNull();
    expect(page.textContent).toContain("Hello {first name}, is this a good time?");
  });

  it("made second says who was first and shows their words, and is saved over them only when pressed again", async () => {
    await open();
    await press(copy.changeLabel(copy.texts.brief));
    type("Mine.");
    first = rohitChanges({ brief: "Rohit wrote this." });
    await press(copy.save);
    expect(alerts()).toEqual([`${copy.first.changed("Rohit", ["brief"], NOW, "2026-12-20")} ${copy.first.replace}`]);
    expect(top().textContent).toContain(`${copy.first.theirs("Rohit", "brief")}Rohit wrote this.`);
    expect(top().querySelector("textarea")?.value).toBe("Mine.");
    expect(kind.draft?.shape.brief).toBe("Rohit wrote this.");
    await press(copy.save);
    expect(kind.draft?.shape.brief).toBe("Mine.");
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("of one answer keeps an answer somebody else added meanwhile", async () => {
    await open();
    await press("Wants a demo");
    type("Wants a free demo");
    const theirs = { key: "theirs", name: "Best time", type: "time" } as const;
    first = rohitChanges({ finds: [...DRAFT.finds, theirs] });
    await press(copy.save);
    expect(top().textContent).toContain("Best time: A time");
    await press(copy.save);
    expect(kind.draft?.shape.finds.map(({ name }) => name)).toEqual([
      ...["Wants a free demo", "What holds them back", "Day that suits", "Best time"],
    ]);
  });

  it("of its library files sends those ticked, our own item always there, and one retired offered to nobody", async () => {
    await open();
    expect(page.textContent).toContain(`${copy.library.title}Mane Man`);
    await press(copy.library.title);
    const boxes = [...top().querySelectorAll<HTMLInputElement>("input")].map(({ checked, disabled, labels }) => [
      labels?.[0]?.textContent,
      checked,
      disabled,
    ]);
    expect(boxes).toEqual([
      ["Mane Man", true, true],
      ["Hints", false, false],
      ["Tone", false, false],
    ]);
    tick("Tone");
    tick("Hints");
    await press(copy.save);
    expect(sent.map(({ body }) => body.library)).toEqual([["library_hints", "library_tone"]]);
    expect(page.textContent).toContain("Mane Man, Hints, Tone");
  });

  it("of a file retired meanwhile says so, and shows what is left once it is opened again", async () => {
    await open();
    await press(copy.library.title);
    tick("Tone");
    refusal = { code: "invalid_request", fields: ["library"] };
    first = () => {
      kind = { ...kind, files: [OWN, HINTS, { ...TONE, retired: true }] };
    };
    await press(copy.save);
    expect(top().textContent).toContain(copy.changeErrors.library);
    await press("Cancel");
    await press(copy.library.title);
    expect([...top().querySelectorAll("label")].map((each) => each.textContent)).toEqual(["Mane Man", "Hints"]);
  });

  it("whose answer was lost is taken as kept once the kind is read again, and an answer is not added twice", async () => {
    await open();
    await press(copy.addAnswer);
    type("What they asked");
    isLost = true;
    await press(copy.addAnswer);
    expect(document.querySelector("dialog")).toBeNull();
    expect(kind.draft?.shape.finds.filter(({ name }) => name === "What they asked")).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it("refused is said at the box it is of", async () => {
    await open();
    await press(copy.changeLabel(copy.texts.brief));
    type("Say it costs something.");
    refusal = { code: "invalid_request", fields: ["brief.price"] };
    await press(copy.save);
    const box = top().querySelector("textarea");
    expect(box?.getAttribute("aria-invalid")).toBe("true");
    expect(top().textContent).toContain(copy.changeErrors.price);
  });

  it("of a list with one choice goes nowhere, and a name taken is said in the answer's words", async () => {
    await open();
    await press("What holds them back");
    type("Time", 1);
    await press(copy.save);
    expect(sent).toEqual([]);
    expect(top().textContent).toContain(copy.changeErrors.choices);
    type("Time, Family", 1);
    refusal = { code: "invalid_request", fields: ["finds.1.name.twice"] };
    await press(copy.save);
    expect(top().textContent).toContain(copy.changeErrors.name_twice);
  });

  it("takes an answer out once asked", async () => {
    await open();
    await press("Day that suits");
    await press(copy.remove);
    expect(sent).toEqual([]);
    await press(copy.remove);
    expect(kind.draft?.shape.finds.map(({ key }) => key)).toEqual(["wants_demo", "holds_back"]);
  });

  it("cannot be made of a kind retired meanwhile, and says who retired it", async () => {
    await open();
    await press(copy.scorecard.never);
    type("Said a price");
    first = () => {
      kind = { ...kind, retired: did(ROHIT) };
      refusal = { code: "not_changeable" };
    };
    await press(copy.save);
    expect(alerts()).toEqual([copy.first.retired("Rohit")]);
  });

  it("marks the answer the draft added, and nothing is offered to one who may only look", async () => {
    await open();
    const rows = [...page.querySelectorAll("tbody th")].map((each) => each.textContent);
    expect(rows).toContain(`Day that suits ${copy.new}`);
    expect(rows).toContain("Wants a demo");
    act(() => {
      root.unmount();
    });
    kind = kindOf({ mine: false });
    root = createRoot(page);
    await open();
    const names = [...page.querySelectorAll("button")].map(nameOf);
    expect(names).toEqual([copy.versions.new, copy.versions.now]);
  });
});

/** The names a page's head is given are drawn by the frame, so its buttons are pressed here through a phone's foot. */
const onPhone = () => {
  vi.stubGlobal("matchMedia", () => ({
    ...{ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined },
  }));
};

describe("a kind of call's approval", () => {
  beforeEach(onPhone);

  it("shows what it changes, then puts it on calls", async () => {
    await open();
    await press(copy.approve.button);
    const drawer = top();
    expect([...drawer.querySelectorAll("ins")].map((each) => each.textContent)).toEqual([
      " Say the day back.",
      "Day that suits: A day",
    ]);
    // A paragraph that stayed is not read again.
    expect(drawer.textContent).not.toContain("Ask one thing at a time.");
    expect(drawer.textContent).toContain(copy.approve.by(2, "Asha", NOW, "2026-12-20"));
    await press(copy.approve.anyway);
    expect(kind.live?.version).toBe(2);
    expect(document.body.textContent).toContain(copy.approve.done);
  });

  it("is refused where somebody changed it meanwhile, marks what they changed, and goes ahead read again", async () => {
    await open();
    await press(copy.approve.button);
    first = rohitChanges({ opening_en: "Hi {{1}}." });
    await press(copy.approve.anyway);
    expect(kind.live?.version).toBe(1);
    expect(alerts()).toEqual([copy.first.whileReading("Rohit", ["opening_en"], NOW, "2026-12-20")]);
    const titles = [...top().querySelectorAll("h3")].map((each) => each.textContent);
    expect(titles[1]).toBe(copy.approve.changedBy(copy.parts.opening_en, "Rohit", NOW, "2026-12-20"));
    await press(copy.approve.anyway);
    expect(kind.live?.shape.opening_en).toBe("Hi {{1}}.");
  });

  it("somebody else gave first is told, and the reader's own whose answer was lost is done", async () => {
    await open();
    await press(copy.approve.button);
    first = rohitApproves;
    await press(copy.approve.anyway);
    expect(document.querySelector("dialog")).toBeNull();
    expect(alerts()).toEqual([copy.first.approved("Rohit")]);

    act(() => {
      root.unmount();
    });
    kind = kindOf();
    root = createRoot(page);
    await open();
    await press(copy.approve.button);
    isLost = true;
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([]);
    expect(document.body.textContent).toContain(copy.approve.done);
  });

  it("is not offered while something is missing, which is named", async () => {
    kind = kindOf({ live: null, draft: version(1, { ...LIVE, brief: "", voice: null }, ASHA, null) });
    await open();
    await press(copy.approve.button);
    const { needed } = copy.approve;
    expect(top().textContent).toContain(copy.approve.missing([needed.brief, needed.voice]));
    expect(buttonIn(top(), copy.approve.anyway)).toBeUndefined();
  });

  it("is not offered while a flow branches on an answer taken out, and the flow is a link", async () => {
    const finds = LIVE.finds.slice(0, 1);
    kind = kindOf({
      draft: version(2, { ...LIVE, finds }, ASHA, null),
      held_by: [{ id: "first_call", name: "First call" }],
    });
    await open();
    await press(copy.approve.button);
    expect(top().textContent).toContain(`First call${copy.approve.held(1, "What holds them back")}`);
    expect(linksIn(top())).toEqual([["First call", "/settings/flows/first_call"]]);
    expect(buttonIn(top(), copy.approve.anyway)).toBeUndefined();
  });
});

describe("a kind of call held back by its library files", () => {
  beforeEach(onPhone);
  const LIBRARY = "/settings/library";
  const nothing = () => undefined;

  it("is not approved while one is retired, each named with a link", async () => {
    kind = kindOf({ draft: version(2, { ...DRAFT, library: [OLD.id, TONE.id] }, ASHA, null) });
    await open();
    await press(copy.approve.button);
    expect(top().textContent).toContain(`Old${copy.approve.files(1)}`);
    expect(linksIn(top())).toEqual([["Old", LIBRARY]]);
    expect([...top().querySelectorAll("ins")].map((each) => each.textContent)).toEqual(
      expect.arrayContaining(["Old", "Tone"]),
    );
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
    expect(linksIn(top())).toEqual([["Hints", LIBRARY]]);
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
    expect(linksIn(page)).toContainEqual(["Old", LIBRARY]);
  });
});

describe("a whole kind of call", () => {
  beforeEach(onPhone);

  it("has its draft discarded once asked, and not one somebody has changed since", async () => {
    await open();
    await press(copy.more);
    await press(copy.discard.button);
    expect(top().textContent).toContain(copy.discard.asks(2));
    first = rohitChanges({ brief: "Rohit wrote this." });
    await press(copy.discard.button);
    expect(kind.draft?.shape.brief).toBe("Rohit wrote this.");
    expect(alerts()[0]).toContain(copy.first.lookAgain);
    await press(copy.more);
    await press(copy.discard.button);
    await press(copy.discard.button);
    expect(kind.draft).toBeNull();
    expect(alerts()).toEqual([]);
  });

  it("is retired once asked, unless a flow uses it, which is a link", async () => {
    await open();
    await press(copy.more);
    await press(copy.retire.button);
    first = () => {
      kind = {
        ...kind,
        used_by: [
          { id: "first_call", name: "First call" },
          { id: "no_demo", name: "Demo not booked" },
        ],
      };
      refusal = { code: "in_use" };
    };
    await press(copy.retire.button);
    expect(alerts()).toEqual([`First call and Demo not booked${copy.retire.used(2)}`]);
    expect(linksIn(page).map(([, to]) => to)).toEqual(["/settings/flows/first_call", "/settings/flows/no_demo"]);
    refusal = null;
    await press(copy.more);
    await press(copy.retire.button);
    await press(copy.retire.button);
    expect(kind.retired).not.toBeNull();
    // A retired kind offers nothing here but to be brought back, which its head has.
    expect(buttonIn(page, copy.more)).toBeUndefined();
  });

  it("that answers our line is not retired, and nothing is asked", async () => {
    kind = kindOf({ id: ANSWERS_OUR_LINE, name: "Calls to us", keeps: true });
    await open();
    await press(copy.more);
    await press(copy.retire.button);
    expect(alerts()).toEqual([copy.retire.keeps("Calls to us")]);
    expect(sent).toEqual([]);
  });
});
