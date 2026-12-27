// A kind of call changed, approved and retired on its page (apps/ops/src/call-kinds/): what the page says where somebody
// else was first, an answer was lost, a flow holds it back or something is missing. Every person and word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import type { Kind, Shape, Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { said } from "../../apps/ops/src/content/said.ts";
import { CLOSE, DISMISS, states } from "../../packages/ui/words.ts";
import { countedIn } from "../../src/policy/call-tries.ts";
import { ANSWERS_OUR_LINE, newKind, type KindChange } from "../../src/policy/call-kinds.ts";
import { contractChecked } from "./contract-fetch.ts";
import { NOT_TRIED } from "./kind-not-tried.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { alerts, buttonIn, choose, linksIn, nameOf, press, settle, top, type } from "./in-a-drawer.ts";

drawMessages();

const [ASHA, ROHIT] = ["asha@team.test", "rohit@team.test"] as const;
const NOW = "2026-12-20T11:02:00.000Z";
/** Said of one part, or of one answer or line of several. */
const replacesIt = copy.first.replace(["brief"]);
const did = (by: string) => ({ by, at: NOW });
const WHOAMI = {
  signed_in_as: ASHA,
  sign_out: null,
  staff: { enforced: false, listed: true, roles: [], may_call: ["GET /api/flows", "GET /api/flows/{id}"] },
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

let nth = 0;
const revision = () => `11111111-1111-4111-8111-${String((nth += 1)).padStart(12, "0")}`;
const version = (number: number, shape: Shape, set: string, approved: string | null) => ({
  ...{ version: number, shape, set: did(set), approved: approved === null ? null : did(approved) },
});
function kindOf(changes: Partial<Kind> = {}): Kind {
  return {
    ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
    ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent: null, revision: revision() },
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
/** Answers the next write, which was made, as one that failed. */
let isFailed: boolean;
/** Refuses the next write by this, whatever it is. */
let refusal: { code: string; fields?: string[] } | null;
/** The kind's test calls as the server has them: an approval names every one that counts. */
let tries: Tries;
/** Answers the next read of the test calls, in the place of the server. */
let triesAnswer: (() => Promise<Response>) | null;

const STATUS = new Map([
  ["invalid_request", 400],
  ["internal_error", 500],
]);
const refused = (code: string, fields?: string[]) =>
  Response.json(
    { error: { code, request_id: "r-1", ...(fields === undefined ? {} : { fields }) } },
    { status: STATUS.get(code) ?? 409 },
  );

/** The key an answer is kept by: a new one is given none. */
const keyOf = ({ key }: { key: string | null }) => key ?? "added";

type Given = { revision?: string; tries?: string[] } & Partial<Shape>;
function write(path: string, given: Given): Response {
  first?.();
  first = null;
  const { revision: read, ...changes } = given;
  const act = path.split("/")[4] ?? "change";
  if (refusal !== null) return refused(refusal.code, refusal.fields);
  if (read !== undefined && read !== kind.revision) return refused("superseded");
  if (act === "approve" && String(given.tries) !== String(countedIn(tries.callers))) return refused("superseded");
  const newest = kind.draft ?? kind.live;
  if (newest === null) throw new Error("no version");
  if (act === "change") {
    const known = new Set<string | null>([null]);
    for (const { finds, scorecard } of [kind.live?.shape, kind.draft?.shape].flatMap((each) => each ?? [])) {
      for (const { key } of [...finds, ...scorecard]) known.add(key);
    }
    const { finds = newest.shape.finds, scorecard = newest.shape.scorecard } = changes;
    if ([...finds, ...scorecard].some(({ key }) => !known.has(key))) return refused("invalid_request", ["key"]);
    const shape = {
      ...{ ...newest.shape, ...changes },
      finds: finds.map((find) => ({ ...find, key: keyOf(find) })),
      scorecard: scorecard.map((line) => ({ ...line, key: keyOf(line) })),
    };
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
  [sent, first, isLost, isFailed, refusal] = [[], null, false, false, null];
  [tries, triesAnswer] = [NOT_TRIED, null];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://ops.maneman.test").pathname;
      if (path === "/api/whoami") return Promise.resolve(Response.json(WHOAMI));
      if (path.endsWith("/tries")) {
        const answer = triesAnswer?.() ?? Promise.resolve(Response.json(tries));
        triesAnswer = null;
        return answer;
      }
      if ((init?.method ?? "GET") === "GET") return Promise.resolve(Response.json({ kind }));
      const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Given;
      sent.push({ path, body });
      const answer = write(path, body);
      if (isFailed) {
        isFailed = false;
        return Promise.resolve(refused("internal_error"));
      }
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

async function open(): Promise<void> {
  act(() => {
    root.render(createElement(KindScreen, { kindId: kind.id }));
  });
  await settle();
}
async function reopen(): Promise<void> {
  act(() => {
    root.unmount();
  });
  root = createRoot(page);
  await open();
}
/** Somebody else's change, saved as the reader's own is on its way. */
const rohitChanges = (changes: Partial<Shape>) => () => {
  const shape = { ...(kind.draft ?? kind.live)?.shape, ...changes } as Shape;
  kind = { ...kind, draft: version(2, shape, ROHIT, null), revision: revision() };
};
const rohitChangesAndApproves = (changes: Partial<Shape>) => () => {
  rohitChanges(changes)();
  rohitApproves();
};
const discarded = () => {
  kind = { ...kind, draft: null, revision: revision() };
};
const rohitApproves = () => {
  kind = { ...kind, live: version(2, kind.draft?.shape ?? LIVE, ASHA, ROHIT), draft: null, revision: revision() };
};

describe("a kind of call's page", () => {
  it("retired with a draft waiting shows what calls went by, with nothing new and none on calls now", async () => {
    kind = kindOf({ retired: did(ROHIT) });
    await open();
    expect(page.textContent).toContain("End the call kindly.");
    expect(page.textContent).not.toContain("Say the day back.");
    expect(page.textContent).not.toContain("Day that suits");
    expect([...page.querySelectorAll("button")].map(nameOf)).not.toContain(copy.versions.now);
    expect(page.querySelector("ins")).toBeNull();

    kind = kindOf({ live: null, retired: did(ROHIT) });
    await reopen();
    expect(page.textContent).toContain("Say the day back.");
  });

  it("told nothing of the person says so", async () => {
    kind = kindOf({ draft: null, live: version(1, { ...LIVE, told: [] }, ASHA, ASHA) });
    await open();
    const row = [...page.querySelectorAll("tr")].find((each) => each.textContent.startsWith(copy.told.person));
    expect(row?.textContent).toBe(`${copy.told.person}${copy.told.none}`);
  });
});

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
    expect(alerts()).toEqual([`${copy.first.changed("Rohit", ["brief"], NOW, "2026-12-20")} ${replacesIt}`]);
    expect(top().textContent).toContain(`${copy.first.theirs("Rohit", "brief")}Rohit wrote this.`);
    expect(top().querySelector("textarea")?.value).toBe("Mine.");
    expect(kind.draft?.shape.brief).toBe("Rohit wrote this.");
    await press(copy.save);
    expect(kind.draft?.shape.brief).toBe("Mine.");
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("made over words somebody changed and approved shows them, and puts none in their place unread", async () => {
    await open();
    await press(copy.changeLabel(copy.texts.brief));
    type("Mine.");
    first = rohitChangesAndApproves({ brief: "Rohit wrote this." });
    await press(copy.save);
    expect(alerts()).toEqual([`${copy.first.approvedChanged("Rohit", ["brief"], NOW, "2026-12-20")} ${replacesIt}`]);
    expect(top().textContent).toContain(`${copy.first.theirs("Rohit", "brief")}Rohit wrote this.`);
    await press(copy.save);
    expect(kind.draft?.shape.brief).toBe("Mine.");
    expect(kind.live?.shape.brief).toBe("Rohit wrote this.");
  });

  it.each([
    ["taken out", rohitChanges({ finds: LIVE.finds })],
    ["discarded with its draft", discarded],
  ])("of an answer %s meanwhile puts it back once pressed again", async (_, theirs) => {
    await open();
    await press("Day that suits");
    type("Day they want");
    first = theirs;
    await press(copy.save);
    expect(alerts()).toEqual([expect.stringMatching(new RegExp(` ${copy.first.putBack}$`))]);
    await press(copy.save);
    expect(document.querySelector("dialog")).toBeNull();
    expect(kind.draft?.shape.finds.map(({ name }) => name)).toEqual([
      ...["Wants a demo", "What holds them back", "Day they want"],
    ]);
  });

  it("of a scorecard line taken out meanwhile puts it back once pressed again", async () => {
    const line = { key: "area", question: "Asked where they live", yes_when: "They asked before the day" };
    const { scorecard } = LIVE;
    kind = kindOf({ draft: version(2, { ...DRAFT, scorecard: [...scorecard, line] }, ASHA, null) });
    await open();
    await press("Asked where they live");
    type("Asked their area");
    first = rohitChanges({ scorecard });
    await press(copy.save);
    expect(alerts()).toEqual([
      `${copy.first.changed("Rohit", ["scorecard"], NOW, "2026-12-20")} ${copy.first.putBack}`,
    ]);
    await press(copy.save);
    expect(document.querySelector("dialog")).toBeNull();
    expect(kind.draft?.shape.scorecard.map(({ question }) => question)).toEqual([
      ...scorecard.map(({ question }) => question),
      "Asked their area",
    ]);
  });

  it("that takes an answer out, refused, says to remove it again, which does and keeps what they changed", async () => {
    await open();
    await press("Day that suits");
    await press(copy.remove);
    first = rohitChanges({ brief: "Rohit wrote this." });
    await press(copy.remove);
    expect(alerts()).toEqual([
      `${copy.first.changed("Rohit", ["brief"], NOW, "2026-12-20")} ${copy.removing.answer.again}`,
    ]);
    await press(copy.remove);
    await press(copy.remove);
    expect(document.querySelector("dialog")).toBeNull();
    expect(kind.draft?.shape).toMatchObject({ brief: "Rohit wrote this.", finds: LIVE.finds });
  });

  it.each([
    [
      "brief",
      copy.changeLabel(copy.texts.brief),
      () => {
        type("Mine.");
      },
      said.unsaved.body(["brief"]),
    ],
    [
      "low score",
      copy.scorecard.low,
      () => {
        type("60");
      },
      said.unsaved.body(["number"]),
    ],
    ["details", copy.told.person, () => top().querySelector<HTMLElement>("input")?.click(), said.unsaved.choices],
    [
      "set up",
      copy.setUpRows.voice,
      () => {
        choose(1);
      },
      said.unsaved.choices,
    ],
  ])("of the %s is not left unsaved without being asked", async (_, opener, changes, words) => {
    await open();
    await press(opener);
    await press(CLOSE);
    expect(document.querySelector("dialog")).toBeNull();
    await press(opener);
    act(() => {
      changes();
    });
    await press(CLOSE);
    expect(top().textContent).toContain(words);
    await press(said.unsaved.no);
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    await press(CLOSE);
    await press(said.unsaved.yes);
    expect(document.querySelector("dialog")).toBeNull();
    expect(sent).toEqual([]);
  });

  it("chooses the answer that says a call worked, of its yes-or-no answers and lists alone", async () => {
    await open();
    const row = () => [...page.querySelectorAll("tr")].find((each) => each.textContent.startsWith(copy.parts.worked));
    expect(row()?.textContent).toBe(`${copy.parts.worked}${copy.notChosen}`);
    await press(copy.parts.worked);
    const list = [...top().querySelectorAll("select")].find(
      (each) => each.labels[0]?.textContent === copy.parts.worked,
    );
    expect([...(list?.options ?? [])].map(({ text }) => text)).toEqual([
      ...[copy.notChosen, "Wants a demo", "Wants a demo: No"],
      ...["What holds them back: Time", "What holds them back: Family"],
    ]);
    act(() => {
      if (list !== undefined) list.selectedIndex = 1;
      list?.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await press(copy.save);
    const { revision: _, ...changes } = sent[0]?.body ?? {};
    expect(changes).toEqual({ worked: { key: "wants_demo", is: "true" } });
    expect(row()?.textContent).toContain("Wants a demo");
  });

  it("of one answer keeps an answer somebody else added meanwhile", async () => {
    await open();
    await press("Wants a demo");
    type("Wants a free demo");
    const theirs = { key: "theirs", name: "Best time", type: "time" } as const;
    first = rohitChanges({ finds: [...DRAFT.finds, theirs] });
    await press(copy.save);
    expect(alerts()).toEqual([`${copy.first.changed("Rohit", ["finds"], NOW, "2026-12-20")} ${copy.first.addYours}`]);
    expect(top().textContent).toContain("Best time: A time");
    await press(copy.save);
    expect(kind.draft?.shape.finds.map(({ name }) => name)).toEqual([
      ...["Wants a free demo", "What holds them back", "Day that suits", "Best time"],
    ]);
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

  it("kept behind an answer that failed is taken as kept, and one that was not says to check", async () => {
    await open();
    await press(copy.changeLabel(copy.texts.brief));
    type("Mine.");
    isFailed = true;
    await press(copy.save);
    expect(document.querySelector("dialog")).toBeNull();
    expect(page.textContent).toContain("Mine.");

    await press(copy.changeLabel(copy.texts.brief));
    type("Mine again.");
    refusal = { code: "internal_error" };
    await press(copy.save);
    // Over the drawer's buttons, as every other form says it.
    expect(top().querySelector("form [role=alert]")?.textContent).toBe(copy.changeErrors.internal_error);
    expect(sent).toHaveLength(2);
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
    kind = kindOf({ mine: false });
    await reopen();
    const names = [...page.querySelectorAll("button")].map(nameOf);
    expect(names).toEqual([copy.versions.new, copy.versions.now]);
  });
});

/** What two people may be at: how it is opened, what the reader does there, and what somebody else put meanwhile. */
interface AtOnce {
  readonly part: KindChange["part"];
  readonly opener: string;
  readonly mine: () => void;
  readonly theirs: Partial<Shape>;
  /** Their words, as they are read before anything goes over them. */
  readonly reads: string;
  /** What pressing again does to them. */
  readonly again: string;
}
const [LINE, ...LINES] = LIVE.scorecard;
if (LINE === undefined) throw new Error("a kind begins with no line in its scorecard");
const mine = () => {
  type("Mine.");
};
const { addYours } = copy.first;
const AT_ONCE: AtOnce[] = [
  {
    ...{ part: "brief", opener: copy.changeLabel(copy.texts.brief), mine, reads: "Theirs.", again: replacesIt },
    theirs: { brief: "Theirs." },
  },
  {
    ...{ part: "finds", opener: "Wants a demo", mine, reads: `Theirs: ${copy.types.yes_no}`, again: replacesIt },
    theirs: { finds: [{ key: "wants_demo", name: "Theirs", type: "yes_no" }, ...DRAFT.finds.slice(1)] },
  },
  {
    ...{ part: "scorecard", opener: LINE.question, mine, reads: `Theirs ${LINE.yes_when}`, again: replacesIt },
    theirs: { scorecard: [{ ...LINE, question: "Theirs" }, ...LINES] },
  },
  {
    ...{ part: "told", opener: copy.told.person, reads: copy.details.amount_due, again: copy.first.replace(["told"]) },
    mine: () => top().querySelector<HTMLElement>("input")?.click(),
    theirs: { told: ["amount_due"] },
  },
  {
    ...{ part: "team", opener: copy.setUpRows.team, reads: copy.teams.care, again: addYours },
    mine: () => {
      choose(1);
    },
    theirs: { team: "care" },
  },
];

describe("two people at one kind of call", () => {
  const today = "2026-12-20";

  it.each(AT_ONCE)("read what the other put in its $part before anything goes over it", async (at) => {
    for (const isApproved of [false, true]) {
      kind = kindOf();
      await reopen();
      await press(at.opener);
      act(at.mine);
      first = (isApproved ? rohitChangesAndApproves : rohitChanges)(at.theirs);
      await press(copy.save);
      const says = isApproved ? copy.first.approvedChanged : copy.first.changed;
      expect(alerts()).toEqual([`${says("Rohit", [at.part], NOW, today)} ${at.again}`]);
      expect(top().textContent).toContain(at.reads);
      expect((kind.draft ?? kind.live)?.shape).toMatchObject(at.theirs);
      await press(copy.save);
      expect(document.querySelector("dialog")).toBeNull();
    }
  });

  it.each(AT_ONCE)("read what calls go by of its $part, the draft discarded, before it is replaced", async (at) => {
    kind = kindOf({ live: version(1, { ...LIVE, ...at.theirs }, ASHA, ASHA) });
    await open();
    await press(at.opener);
    act(at.mine);
    first = discarded;
    await press(copy.save);
    // The draft is gone, so there is nothing for theirs to be in place of, and nothing on calls is new.
    expect(alerts()).toEqual([`${copy.first.discarded} ${addYours}`]);
    expect(top().querySelector("section h3")?.textContent).toBe(copy.first.stands(at.part, true));
    expect(top().textContent).toContain(at.reads);
    expect(top().querySelector("ins, del")).toBeNull();
  });

  it.each(AT_ONCE)("approve only what they read of its $part", async (at) => {
    onPhone();
    kind = kindOf();
    await reopen();
    await press(copy.approve.button);
    first = rohitChanges(at.theirs);
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([copy.first.whileReading("Rohit", [at.part], NOW, today)]);
    expect(top().querySelector("ins")?.textContent).toContain(at.reads);
    expect(kind.live?.version).toBe(1);

    kind = kindOf();
    await reopen();
    await press(copy.approve.button);
    first = rohitChangesAndApproves(at.theirs);
    await press(copy.approve.anyway);
    expect(document.querySelector("dialog")).toBeNull();
    expect(alerts()).toEqual([`${copy.first.approvedChanged("Rohit", [at.part], NOW, today)} ${copy.first.lookAgain}`]);
  });

  it("are told where a version is used again over a change made in another tab", async () => {
    kind = kindOf({
      draft: null,
      history: [2, 1].map((number) => ({ version: number, approved: did(ASHA), changes: [] })),
    });
    await open();
    await press(copy.history.useLabel(copy.history.by("Asha", "20 Dec")));
    first = () => {
      kind = {
        ...kind,
        draft: version(3, { ...LIVE, brief: "From the other tab." }, ASHA, null),
        revision: revision(),
      };
    };
    await press(copy.history.yes);
    expect(alerts()).toEqual([`${copy.first.changed("Asha", ["brief"], NOW, today)} ${copy.first.lookAgain}`]);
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

    kind = kindOf();
    await reopen();
    await press(copy.approve.button);
    first = rohitChangesAndApproves({ brief: "Rohit wrote this." });
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([
      `${copy.first.approvedChanged("Rohit", ["brief"], NOW, "2026-12-20")} ${copy.first.lookAgain}`,
    ]);

    kind = kindOf();
    await reopen();
    await press(copy.approve.button);
    isLost = true;
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([]);
    expect(document.body.textContent).toContain(copy.approve.done);

    kind = kindOf();
    await reopen();
    await press(copy.approve.button);
    isFailed = true;
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([]);
    expect(sent.filter(({ path }) => path.endsWith("/approve"))).toHaveLength(4);
  });

  it("somebody else gave first is told only until the page is changed", async () => {
    await open();
    await press(copy.approve.button);
    first = rohitApproves;
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([copy.first.approved("Rohit")]);
    await press(copy.changeLabel(copy.texts.brief));
    type("Mine.");
    await press(copy.save);
    expect(kind.draft?.shape.brief).toBe("Mine.");
    expect(alerts()).toEqual([]);
  });

  it("held by a flow after somebody changed it says the flow alone", async () => {
    await open();
    await press(copy.approve.button);
    first = rohitChanges({ finds: LIVE.finds.slice(0, 1) });
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([copy.first.whileReading("Rohit", ["finds", "finds"], NOW, "2026-12-20")]);
    first = () => {
      kind = { ...kind, held_by: [{ id: "first_call", name: "First call" }] };
      refusal = { code: "in_use" };
    };
    await press(copy.approve.anyway);
    expect(alerts()).toEqual([`First call${copy.approve.held(1, "What holds them back")}`]);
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

describe("a kind of call's approval, by its test calls", () => {
  beforeEach(onPhone);
  const caller = (score: number, was: number, is: "better" | "worse") => ({
    ...{ id: "c-1", name: "Busy, call later", part: "In a meeting.", goes_well: "It asks when to call.", is },
    ...{ why: "It asked for a day at once.", broken: [], now: { id: "was", score: was }, next: { id: "is", score } },
  });
  const GOOD: Tries = {
    ...{ ...NOT_TRIED, stands: "as_good", averages: { now: 80, next: 90 } },
    callers: [caller(90, 80, "better")],
  };
  const WORSE: Tries = { ...GOOD, stands: "worse", callers: [caller(70, 80, "worse")] };
  const namesOf = (foot: readonly string[]) => foot.filter((name) => buttonIn(top(), name) !== undefined);
  const { button, anyway, keep, endedSince, fell } = copy.approve;

  it("is Approve where none did worse, and names every test call that was read", async () => {
    tries = GOOD;
    await open();
    await press(button);
    expect(namesOf([button, anyway, keep])).toEqual([button]);
    await press(button);
    expect(sent.at(-1)?.body.tries).toEqual(["is", "was"]);
    expect(document.body.textContent).toContain(copy.approve.done);
  });

  it("keeps changing where one did worse, and is given anyway all the same", async () => {
    tries = WORSE;
    await open();
    await press(button);
    // The way out is "Keep changing" alone, so that both stand in one row on a phone.
    expect(namesOf([button, anyway, keep, DISMISS.cancel])).toEqual([anyway, keep]);
    await press(keep);
    expect([document.querySelector("dialog"), kind.live?.version, sent]).toEqual([null, 1, []]);
    await press(button);
    await press(anyway);
    expect(kind.live?.version).toBe(2);
  });

  it("is held where a test call ended as it was read, and shows it before the next press", async () => {
    await open();
    await press(button);
    tries = WORSE;
    await press(anyway);
    expect([alerts(), kind.live?.version]).toEqual([[endedSince], 1]);
    expect(top().textContent).toContain(fell("Busy, call later", caller(70, 80, "worse")));
    await press(anyway);
    expect([alerts(), kind.live?.version]).toEqual([[], 2]);
  });

  it("waits for its test calls, and offers no approval where they cannot be read", async () => {
    let arrive: (answer: Response) => void = () => undefined;
    triesAnswer = () => new Promise((done) => (arrive = done));
    await open();
    await press(button);
    expect(namesOf([button, anyway, keep])).toEqual([]);
    arrive(refused("internal_error"));
    await settle();
    expect(namesOf([button, anyway, keep])).toEqual([]);
    await press(states.retry);
    expect(namesOf([button, anyway, keep])).toEqual([anyway]);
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
