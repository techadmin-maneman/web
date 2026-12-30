// How a kind's agent stands, on its page and in the list (apps/ops/src/call-kinds/): what each says, what was refused
// sent again, and what somebody changed at the call provider read and used as a draft. Every person and word is made up.

import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentBadge, agentFact, agentToDo, type Agent } from "../../apps/ops/src/call-kinds/agent-state.ts";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import { KindsScreen } from "../../apps/ops/src/call-kinds/KindsScreen.tsx";
import type { Kind, KindListed } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { libraryItemPath } from "../../apps/ops/src/lib/library-item.ts";
import { newKind } from "../../src/policy/call-kinds.ts";
import { SAID } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { triesFor } from "./kind-not-tried.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const ASHA = "asha@team.test";
const ROHIT = "rohit@team.test";
/** 4:32 pm in India, a Sunday. */
const NOW = "2026-12-20T11:02:00.000Z";
const TODAY = "2026-12-20";
const EARLIER = "2026-12-20T10:42:00.000Z";
const FRIDAY = "2026-12-18T00:31:00.000Z";
const did = (by: string) => ({ by, at: "2026-12-10T06:00:00.000Z" });
const revision = (nth: number) => `11111111-1111-4111-8111-${String(nth).padStart(12, "0")}`;

const LIVE = {
  ...newKind("growth"),
  ...{ opening_en: "Hello {{1}}.", opening_hi: "नमस्ते {{1}}, कैसे हैं आप?", voice: "asha" as const },
  brief: "Ask one thing at a time.",
};
const WELL: Agent = { state: "up_to_date", waits: false, synced: EARLIER, fault: null, changed_outside: null };
const REFUSED: Agent = {
  ...WELL,
  state: "not_updated",
  fault: { why: "refused", too_long: null, again: false, since: EARLIER },
};
/** By how much its library files are too long together, and the longest. */
const LONG = { pages: 3, longest: { id: "library_questions", name: "Demo questions" } };
const UNREACHABLE = { why: "unreachable", too_long: null, again: false, since: FRIDAY } as const;
const outside = (parts: NonNullable<Agent["changed_outside"]>["parts"], back: string | null = EARLIER): Agent => ({
  ...WELL,
  state: back === null ? "updating" : "up_to_date",
  changed_outside: { found: FRIDAY, put_back: back, parts },
});
const THEIRS = "Ask two things.";

const kindWith = (agent: Agent | null, changes: Partial<Kind> = {}): Kind => ({
  ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
  ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent, revision: revision(1) },
  ...{ live: { version: 1, shape: LIVE, set: did(ASHA), approved: did(ASHA) }, draft: null },
  ...changes,
});
const draftOf = (shape: Partial<typeof LIVE>, by = ASHA): Kind["draft"] => ({
  ...{ version: 2, shape: { ...LIVE, ...shape }, set: did(by), approved: null },
});
const listed = (
  id: string,
  name: string,
  agent: KindListed["agent"],
  changes: Partial<KindListed> = {},
): KindListed => ({
  ...{ id, name, team: "growth", retired: false, approved: true, changed: false, missing: [], agent, last_test: null },
  ...changes,
});
const refusedInList = { state: "not_updated", why: "refused", changed_outside: false } as const;

/** The kind and the list as the server has them. */
let kind: Kind;
let kinds: KindListed[];
let sent: { path: string; body: unknown }[];
/** How the next write is answered: made, made with its answer lost, or refused. */
let write: () => Response | Error;
let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date", "setInterval", "clearInterval"] });
  [kind, kinds, sent] = [kindWith(WELL), [], []];
  write = () => Response.json({ kind });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://ops.maneman.test").pathname;
      if (path === "/api/whoami") return Promise.reject(new TypeError("not asked here"));
      if (path.endsWith("/tries")) return Promise.resolve(Response.json(triesFor(kind)));
      if ((init?.method ?? "GET") === "GET") {
        return Promise.resolve(Response.json(path === "/api/call-kinds" ? { kinds, teams: ["growth"] } : { kind }));
      }
      sent.push({ path, body: JSON.parse(typeof init?.body === "string" ? init.body : "null") });
      const answer = write();
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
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

const refuse = (code: string, status = 409, fields?: string[]) =>
  Response.json({ error: { code, request_id: "r-1", ...(fields === undefined ? {} : { fields }) } }, { status });
const settle = async () => {
  for (let turn = 0; turn < 4; turn += 1) await answered();
};
async function show<Props extends object>(screen: FunctionComponent<Props>, props: Props): Promise<void> {
  act(() => {
    root.render(createElement(screen, props));
  });
  await settle();
}
const open = () => show(KindScreen, { kindId: "demo_booking" });
const top = (): Element => [...document.querySelectorAll("dialog")].at(-1) ?? page;
const named = (name: string) =>
  [...top().querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);
async function press(name: string): Promise<void> {
  const button = named(name);
  if (button === undefined) throw new Error(`no button called ${name}`);
  act(() => {
    button.click();
  });
  await settle();
}
const says = (words: string) => page.textContent.replaceAll("\u00a0", " ").includes(words);
const drawer = () => document.querySelector("dialog")?.textContent.replaceAll("\u00a0", " ") ?? null;
const later = async (seconds: number) => {
  act(() => {
    vi.advanceTimersByTime(seconds * 1000);
  });
  await settle();
};

describe("a kind's agent, beside its name", () => {
  const fact = (agent: Agent) => agentFact(agent, TODAY)?.replaceAll("\u00a0", " ") ?? null;

  it("says when it was brought up to date, by the day once it was another", () => {
    expect(agentBadge("up_to_date")).toBeNull();
    expect(fact(WELL)).toBe("Up to date, 4:12 pm");
    expect(fact({ ...WELL, synced: FRIDAY })).toBe("Up to date, Fri 18 Dec, 6:01 am");
    vi.setSystemTime(new Date("2027-01-04T06:30:00.000Z"));
    expect(fact({ ...WELL, synced: "2026-12-31T00:31:00.000Z" })).toBe("Up to date, Thu 31 Dec 2026, 6:01 am");
  });

  it("says what calls go by while it is on its way, and leaves a refusal to its notice", () => {
    expect(fact({ ...WELL, state: "updating" })).toBe(copy.agent.before);
    expect(fact({ ...WELL, state: "getting_ready", waits: true })).toBe(copy.agent.waits);
    expect(fact(REFUSED)).toBeNull();
    // Until ours is back, calls may go by what somebody put there.
    expect(fact(outside([{ part: "brief", now: THEIRS }], null))).toBeNull();
  });

  it("is something to do only where somebody has to", () => {
    const toDo = (state: Agent["state"], why: "unreachable" | "refused" | "too_long" | null, changed = false) =>
      agentToDo({ state, why, changed_outside: changed });
    expect(toDo("not_updated", "refused", true)).toBe(copy.agent.toDo.refused);
    expect(toDo("not_updated", "too_long")).toBe(copy.agent.toDo.tooLong);
    expect(toDo("up_to_date", null, true)).toBe(copy.agent.toDo.outside);
    expect([toDo("updating", "unreachable"), toDo("up_to_date", null), agentToDo(null)]).toEqual([null, null, null]);
  });
});

describe("an agent the provider refused", () => {
  it("is sent again from its page, which then has no more to say of it", async () => {
    kind = kindWith(REFUSED);
    write = () => {
      kind = kindWith({ ...WELL, state: "updating" });
      return Response.json({ kind });
    };
    await open();
    expect(says("The call provider refused these words at 4:12 pm. Calls use the words before.")).toBe(true);
    await press(copy.agent.tryAgain);
    expect(sent.map(({ path }) => path)).toEqual(["/api/call-kinds/demo_booking/try-again"]);
    expect(says("refused")).toBe(false);
    expect(page.querySelector("[role=alert]")).toBeNull();
  });

  it("says it was refused again, and that calls wait where none has gone by it yet", async () => {
    kind = kindWith({
      ...REFUSED,
      waits: true,
      fault: { why: "refused", too_long: null, again: true, since: EARLIER },
    });
    await open();
    expect(says("Refused again at 4:12 pm. Calls wait for it.")).toBe(true);
  });

  it.each([
    [false, "The call provider refused the approved words at 4:12 pm. Calls use the words before."],
    [true, "The call provider refused the approved words again at 4:12 pm. Calls use the words before."],
  ])(
    "is said of the approved words where a draft stands open, which was never sent: again, %s",
    async (again, words) => {
      const fault = { why: "refused", too_long: null, again, since: EARLIER } as const;
      kind = kindWith({ ...REFUSED, fault }, { draft: draftOf({ brief: "Shorter." }) });
      await open();
      expect(says(words)).toBe(true);
    },
  );

  it("is told as it comes by itself, in a region that was there before it", async () => {
    kind = kindWith({ ...WELL, state: "updating" });
    await open();
    const told = page.querySelector("[role=status]");
    expect(told?.textContent).toBe("");
    kind = kindWith(REFUSED);
    await later(30);
    expect(page.querySelector("[role=status]")).toBe(told);
    expect(told?.textContent).toContain("The call provider refused these words");
  });

  it("sent again by somebody else first is on its way all the same", async () => {
    kind = kindWith(REFUSED);
    await open();
    write = () => {
      kind = kindWith({ ...WELL, state: "updating" });
      return refuse("superseded");
    };
    await press(copy.agent.tryAgain);
    expect(named(copy.agent.tryAgain)).toBeUndefined();
    expect(page.querySelector("[role=alert]")).toBeNull();
  });

  it("not sent again, as nobody answered, says so and can be tried once more", async () => {
    kind = kindWith(REFUSED);
    write = () => new TypeError("the answer was lost");
    await open();
    await press(copy.agent.tryAgain);
    expect(page.querySelector("[role=alert]")?.textContent).not.toBe("");
    expect(named(copy.agent.tryAgain)).toBeDefined();
  });

  it("is only read by who may not change the kind", async () => {
    kind = kindWith(REFUSED, { mine: false });
    await open();
    expect(says("The call provider refused these words")).toBe(true);
    expect(named(copy.agent.tryAgain)).toBeUndefined();
  });
});

describe("an agent that is not in step for another reason", () => {
  drawMessages();

  it("says since when the provider has not answered, and nothing once it is up to date", async () => {
    kind = kindWith({ ...WELL, state: "getting_ready", waits: true, synced: null, fault: UNREACHABLE });
    await open();
    expect(says("hasn’t answered since Fri 18 Dec, 6:01 am. We try again every 15 minutes.")).toBe(true);
    kind = kindWith({ ...WELL, fault: UNREACHABLE });
    await later(30);
    expect(says("hasn’t answered")).toBe(false);
  });

  it.each([
    { fault: null, said: copy.approve.done, not: null },
    { fault: UNREACHABLE, said: copy.approve.doneAlone, not: copy.approve.done },
  ])("is approved saying when calls use it only while the provider answers: $said", async ({ fault, said, not }) => {
    // The page's buttons stand in a phone's foot, where no frame is needed to draw them.
    const phone = { matches: true, addEventListener: () => undefined, removeEventListener: () => undefined };
    vi.stubGlobal("matchMedia", () => phone);
    const agent: Agent = { ...WELL, state: fault === null ? "up_to_date" : "updating", fault };
    kind = kindWith(agent, { draft: draftOf({ brief: THEIRS }) });
    await open();
    write = () => {
      kind = kindWith({ ...agent, state: "updating" });
      return Response.json({ kind });
    };
    await press(copy.approve.button);
    await press(copy.approve.anyway);
    expect(sent).toHaveLength(1);
    expect(document.body.textContent).toContain(said);
    if (not !== null) expect(document.body.textContent).not.toContain(not);
  });

  it("too long says so of its library files, and leads to the longest", async () => {
    const fault = { why: "too_long", too_long: LONG, again: false, since: EARLIER } as const;
    kind = kindWith({ ...REFUSED, fault }, { draft: draftOf({ brief: "Shorter." }) });
    await open();
    const tooLong = copy.approve.tooLong(3).replaceAll("\u00a0", " ");
    expect(says(`${tooLong}Demo questions. Calls use the words before.`)).toBe(true);
    const [link] = page.querySelectorAll<HTMLAnchorElement>("[role=status] a");
    expect([link?.textContent, link?.getAttribute("href")]).toEqual([
      "Demo questions",
      libraryItemPath("library_questions"),
    ]);
  });
});

describe("the approved version beside a draft", () => {
  const shorter = { draft: draftOf({ brief: "Shorter." }) };
  const tooLong = { why: "too_long", too_long: LONG, again: false, since: EARLIER } as const;
  // As on a phone, where the page's acts are at its foot.
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({
      ...{ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined },
    }));
  });
  const discarded = async () => {
    await press(copy.more);
    await press(copy.discard.button);
    return drawer();
  };

  it.each<readonly [string, Agent]>([
    ["refused", REFUSED],
    ["too long", { ...REFUSED, fault: tooLong }],
    ["updating", { ...WELL, state: "updating" }],
    ["getting ready", { ...WELL, state: "getting_ready", waits: true, synced: null }],
    ["changed outside, ours not back", outside([{ part: "brief", now: THEIRS }], null)],
  ])("is not said to be on calls, nor calls to go by it, where its agent is %s", async (_how, agent) => {
    kind = kindWith(agent, shorter);
    await open();
    expect(named(copy.versions.approved)).toBeDefined();
    expect(says(copy.versions.now)).toBe(false);
    await press(copy.versions.approved);
    expect(says(LIVE.brief)).toBe(true);
    const asks = await discarded();
    expect(asks).toContain(copy.discard.stays);
    expect(asks).not.toContain(copy.discard.body);
  });

  it.each<readonly [string, Agent | null]>([
    ["is up to date", WELL],
    ["had ours put back", outside([{ part: "brief", now: THEIRS }])],
    ["is kept by nobody", null],
  ])("is on calls where its agent %s", async (_how, agent) => {
    kind = kindWith(agent, shorter);
    await open();
    expect(named(copy.versions.now)).toBeDefined();
    expect(named(copy.versions.approved)).toBeUndefined();
    expect(await discarded()).toContain(copy.discard.body);
  });
});

describe("an agent on its way", () => {
  const updating: Agent = { ...WELL, state: "updating", fault: UNREACHABLE };

  it("is looked at again until it is there, and no longer", async () => {
    kind = kindWith(updating);
    await open();
    kind = kindWith(REFUSED);
    await later(30);
    expect(says("The call provider refused these words")).toBe(true);
    kind = kindWith(WELL);
    await later(300);
    expect(says("The call provider refused these words")).toBe(true);
  });

  it("takes nothing somebody else changed meanwhile, which a change of one's own is told of", async () => {
    kind = kindWith(updating);
    await open();
    kind = kindWith(REFUSED, { draft: draftOf({ brief: THEIRS }, ROHIT), revision: revision(2) });
    await later(30);
    expect(says(THEIRS)).toBe(false);
    expect(says("hasn’t answered")).toBe(true);
  });
});

describe("an agent changed at the provider", () => {
  const changed = outside([
    { part: "other", now: "" },
    { part: "brief", now: THEIRS },
    { part: "opening_en", now: "Hi {{1}}." },
  ]);
  const { outside: words } = copy.agent;

  it("shows their words beside ours, and makes a draft of them", async () => {
    kind = kindWith(changed);
    write = () => {
      kind = kindWith(WELL, { draft: draftOf({ opening_en: "Hi {{1}}.", brief: THEIRS }), revision: revision(2) });
      return Response.json({ kind });
    };
    await open();
    expect(says("Changed outside the console, and put back today, 4:12 pm.")).toBe(true);
    await press(words.see);
    expect(drawer()).toContain("Put backToday, 4:12 pm");
    expect([...document.querySelectorAll("dialog h3")].map((each) => each.textContent)).toEqual([
      ...[copy.texts.opening_en, copy.texts.brief],
    ]);
    const marked = (how: string) => [...document.querySelectorAll(`dialog ${how}`)].map((each) => each.textContent);
    expect([marked("del"), marked("ins")]).toEqual([
      ["Hello", "one thing at a time."],
      ["Hi", "two things."],
    ]);
    await press(words.use);
    expect(sent.map(({ body }) => body)).toEqual([{ revision: revision(1), opening_en: "Hi {{1}}.", brief: THEIRS }]);
    expect(document.querySelector("dialog")).toBeNull();
    expect(says(words.title)).toBe(false);
    // The page goes on with the draft.
    expect(named(copy.versions.now)).toBeDefined();
  });

  it("asks before their words take the place of what the draft there says", async () => {
    kind = kindWith(changed, { draft: draftOf({ brief: "Ask nothing." }) });
    await open();
    await press(words.see);
    await press(words.use);
    expect(top().textContent).toContain("It takes the place of the brief in the draft there now.");
    expect(sent).toEqual([]);
    await press(words.no);
    expect(sent).toEqual([]);
    await press(words.use);
    await press(words.use);
    expect(sent).toHaveLength(1);
  });

  it("goes to the page with who was first, where somebody changed the kind meanwhile", async () => {
    kind = kindWith(changed);
    await open();
    await press(words.see);
    write = () => {
      kind = kindWith(WELL, { draft: draftOf({ brief: "Rohit's." }, ROHIT), revision: revision(2) });
      return refuse("superseded");
    };
    await press(words.use);
    expect(document.querySelector("dialog")).toBeNull();
    expect(page.querySelector("[role=alert]")?.textContent).toContain(copy.first.lookAgain);
  });

  it("says in the drawer why their words can't be used", async () => {
    kind = kindWith(changed);
    write = () => refuse("invalid_request", 400, ["brief.link"]);
    await open();
    await press(words.see);
    await press(words.use);
    expect(drawer()).toContain(copy.changeErrors.link);
  });

  it("is only read by who may not change the kind", async () => {
    kind = kindWith(changed, { mine: false });
    await open();
    await press(words.see);
    expect(drawer()).toContain("two things.");
    expect(named(words.use)).toBeUndefined();
  });

  it("has nothing to open where none of our words were changed, and says when ours is not back yet", async () => {
    kind = kindWith(outside([{ part: "other", now: "" }], null));
    await open();
    expect(says("Changed outside the console, and being put back.")).toBe(true);
    expect(named(words.see)).toBeUndefined();
  });

  it.each([
    [{ why: "refused", too_long: null, again: false, since: EARLIER }, "refused these words at 4:12 pm."],
    [
      { why: "too_long", too_long: LONG, again: false, since: EARLIER },
      "The library items are too long together, by about 3 pages. The longest is Demo questions.",
    ],
  ] as const)("is not said to be put back, nor to be on our words, while ours is not sent: %o", async (fault, why) => {
    const { changed_outside } = outside([{ part: "brief", now: THEIRS }], null);
    kind = kindWith({ ...REFUSED, fault, changed_outside });
    await open();
    expect(says(why)).toBe(true);
    expect(says("Changed outside the console.")).toBe(true);
    expect(says("being put back")).toBe(false);
    expect(says(copy.agent.before)).toBe(false);
    expect(named(words.see)).toBeDefined();
  });
});

describe("the agents in the list", () => {
  drawMessages();
  /** What the message at the foot of the window says, none that is on its way out. */
  const saidNow = () => document.querySelector("[data-messages] > :not([data-going])")?.textContent;

  const rows = () =>
    [...page.querySelectorAll("tbody tr")].map((row) => ({
      says: [...row.querySelectorAll("a, td:not([class*=actions])")].map((each) => each.textContent),
      hasAct: row.querySelector("button") !== null,
    }));

  it("each say what to do, and one refused is sent again by whoever may change it", async () => {
    kinds = [
      listed("demo_booking", "Demo booking", refusedInList),
      listed("reminder", "Visit reminder", refusedInList, { team: "care" }),
      listed("after_fit", "After a fit", { ...refusedInList, why: "too_long" }),
      // What a draft waits for goes first: approved, it takes the place of what was refused, or changed there.
      listed("hair_check", "Hair check", refusedInList, { changed: true }),
      listed("old_lead", "Old lead", { state: "up_to_date", why: null, changed_outside: true }, { changed: true }),
      listed("due", "Service due", { state: "up_to_date", why: null, changed_outside: true }),
      listed("to_us", "Calls to us", { state: "updating", why: null, changed_outside: false }, { changed: true }),
    ];
    await show(KindsScreen, {});
    const { refused, tooLong, outside: changed } = copy.agent.toDo;
    expect(rows()).toEqual([
      { says: ["Demo booking", copy.lastTest.none, refused], hasAct: true },
      { says: ["Visit reminder", copy.lastTest.none, refused], hasAct: false },
      { says: ["After a fit", copy.lastTest.none, tooLong], hasAct: false },
      { says: ["Hair check", copy.lastTest.none, copy.toApprove], hasAct: true },
      { says: ["Old lead", copy.lastTest.none, copy.toApprove], hasAct: false },
      { says: ["Service due", copy.lastTest.none, changed], hasAct: false },
      { says: ["Calls to us", copy.lastTest.none, copy.toApprove], hasAct: false },
    ]);
    write = () => {
      kinds = [listed("demo_booking", "Demo booking", { ...refusedInList, state: "updating", why: null })];
      return Response.json({ kind });
    };
    await press(copy.agent.tryAgain);
    expect(sent.map(({ path }) => path)).toEqual(["/api/call-kinds/demo_booking/try-again"]);
    expect(rows()).toEqual([{ says: ["Demo booking", copy.lastTest.none, ""], hasAct: false }]);
    expect(says(copy.agent.updating)).toBe(true);
  });

  it("say so where one was not sent again, and that it is saved where somebody else sent it first", async () => {
    kinds = [listed("demo_booking", "Demo booking", refusedInList)];
    write = () => refuse("internal_error", 500);
    await show(KindsScreen, {});
    await press(copy.agent.tryAgain);
    expect(saidNow()).toContain("Demo booking: ");
    expect(saidNow()).toContain(UNCONFIRMED);
    write = () => refuse("superseded");
    await press(copy.agent.tryAgain);
    expect(saidNow()).toBe(SAID.saved);
  });

  it("say nothing of an answer that was lost, where the list shows it was sent", async () => {
    kinds = [listed("demo_booking", "Demo booking", refusedInList)];
    write = () => {
      kinds = [listed("demo_booking", "Demo booking", { ...refusedInList, state: "updating", why: null })];
      return refuse("internal_error", 500);
    };
    await show(KindsScreen, {});
    await press(copy.agent.tryAgain);
    expect(says(copy.agent.updating)).toBe(true);
    expect(saidNow()).toBeUndefined();
  });
});
