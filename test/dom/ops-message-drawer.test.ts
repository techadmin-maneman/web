// A message's drawer on its flow's page (apps/ops/src/flows/MessageDrawer.tsx), against the API's own contract: what each
// change, approval and discarding names, and what is said where somebody or WhatsApp came first. Every word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { errorText } from "@maneman/web-kit/refusal";
import { said as copy } from "../../apps/ops/src/content/said.ts";
import type { FlowPage } from "../../apps/ops/src/flows/flow-view.ts";
import { MessageDrawer } from "../../apps/ops/src/flows/MessageDrawer.tsx";
import type { MessageWords } from "../../apps/ops/src/flows/message-said.ts";
import { Remove } from "../../apps/ops/src/flows/Remove.tsx";
import { CLOSE } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

type New = NonNullable<MessageWords["new"]>;

const GOING = "11111111-1111-4111-8111-000000000001";
const DRAFT = "11111111-1111-4111-8111-000000000002";
const LATER = "11111111-1111-4111-8111-000000000003";
const NEHA = { by: "neha.kapoor@maneman.test", at: "2026-12-22T05:20:00.000Z" };
const KARAN = { by: "karan.sethi@maneman.test", at: "2026-12-22T05:34:00.000Z" };

const words = (text: string, open: string) => ({
  text,
  buttons: [
    { kind: "app" as const, label: open, locked: false },
    { kind: "stop" as const, label: "Stop these messages", locked: true },
  ],
});
const fresh = (text: string, open: string, set: typeof NEHA = NEHA) => ({
  ...words(text, open),
  ...{ status: "draft" as const, reason: null, set },
});
const NEW: New = {
  en: fresh("Hi {{1}}, thank you.", "Open the app"),
  hi: fresh("नमस्ते {{1}}, धन्यवाद।", "ऐप खोलें"),
  approved: null,
  went_out: null,
};
const live: MessageWords = {
  message: "after_demo_v1",
  locked: false,
  standing: null,
  going: {
    en: words("Hi {{1}}, all done.", "Open the app"),
    hi: words("नमस्ते {{1}}, काम हो गया।", "ऐप खोलें"),
    approved: null,
    revision: GOING,
  },
  new: null,
  history: [],
  hindi_buttons: null,
  details: [{ number: 1, name: "first name", en: "Rohan", hi: "रोहन" }],
  revision: null,
  longest: { text: 550, label: 25 },
  submits: true,
};
const draft: MessageWords = { ...live, standing: "draft", new: NEW, revision: DRAFT };

let page: HTMLDivElement;
let root: Root;
let sent: { call: string; body: unknown }[];
/** The message as the server has it. */
let kept: MessageWords;
/** What a write comes to: the message as it leaves it, or its refusal. */
let write: () => Response | Promise<Response>;
/** Who on the team has a mobile. */
let testers: string[];
const reread = vi.fn(() => Promise.resolve());
const choose = vi.fn();

const refused = (code: string, status: number, fields?: string[]) =>
  Response.json({ error: { code, request_id: "r", ...(fields && { fields }) } }, { status });
const takes = (now: MessageWords) => () => {
  kept = now;
  return Response.json({ message: now });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  sent = [];
  testers = ["neha.kapoor@maneman.test"];
  reread.mockClear();
  choose.mockClear();
  const answers = (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url, "https://ops.maneman.test");
    if (pathname === "/api/whoami") return Promise.resolve(refused("internal_error", 500));
    if (pathname === "/api/step-testers") return Promise.resolve(Response.json({ people: testers }));
    if ((init?.method ?? "GET") === "GET") return Promise.resolve(Response.json({ message: kept }));
    sent.push({
      call: `${init?.method ?? ""} ${pathname.split("after_demo_v1")[1] ?? ""}`.trim(),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });
    return Promise.resolve(write());
  };
  vi.stubGlobal("fetch", contractChecked("ops", answers));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

/** The flow open: in force, it sends the message three days before a visit. */
const IN_FORCE = {
  starts: [{ event: "visit_booked", often: "once_a_subject" }],
  ...{ only_for: [], leaves: [], falls: [] },
  steps: [
    { id: "wait", kind: "wait", until: { before: "visit", by: { days: 3 } }, next: "message" },
    { id: "message", kind: "message", template: "after_demo_v1", goes: "any_time", late: "any", next: "end" },
    { id: "end", kind: "end", outcome: "done" },
  ],
};
const FLOW = {
  ...{ id: "after", name: "After the demo", version: 2, links: [], reminder_hour: 18, messages: [] },
  definition: IN_FORCE,
  versions: [{ version: 2, definition: IN_FORCE }],
};

/** Takes the step out of the flow, where it may be. */
const REMOVE = "Remove step";
const remove = createElement(Remove, {
  page: { editing: { keep: () => Promise.resolve(null) } } as unknown as FlowPage,
  removing: { now: IN_FORCE as never, button: REMOVE, asks: "Remove it?", body: "" },
});

const open = async (message: MessageWords, { hi_approved = true, isLocked = false } = {}) => {
  kept = message;
  const shown = { flow: FLOW, reread, choose } as unknown as FlowPage;
  const said = { template: "after_demo_v1", approved: true, hi_approved } as FlowPage["flow"]["messages"][number];
  await act(async () => {
    root.render(
      createElement(MessageDrawer, {
        ...{ page: shown, said, title: "Follow-up", above: null, isLocked, remove },
        rows: (stands) => stands,
      }),
    );
    await answered();
  });
};
const text = () => document.body.textContent;
const buttonsOf = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
    (each) => each.textContent.trim() === name || each.getAttribute("aria-label") === name,
  );
const press = async (name: string) => {
  const button = buttonsOf(name).at(-1);
  if (button === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    button.click();
    await answered();
  });
};
const type = (value: string) => {
  const box = document.querySelector<HTMLInputElement | HTMLTextAreaElement>("textarea, input");
  if (box === null) throw new Error("no box");
  act(() => {
    Reflect.set(Object.getPrototypeOf(box) as object, "value", value, box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const change = async (at: number) => {
  const pencils = [...document.querySelectorAll<HTMLButtonElement>("button")].filter((each) =>
    (each.getAttribute("aria-label") ?? each.textContent).startsWith("Change"),
  );
  await act(async () => {
    pencils[at]?.click();
    await answered();
  });
};

describe("a message's words changed in its drawer", () => {
  it("name the words they were written over, and every label", async () => {
    await open(live);
    write = takes(draft);
    await change(0);
    type("Hi {first name}, thank you.");
    await press(EDITING.save);
    const given = { language: "en", text: "Hi {{1}}, thank you.", labels: ["Open the app", "Stop these messages"] };
    expect(sent).toEqual([{ call: "PATCH", body: { ...given, revision: null, going_revision: GOING } }]);
    expect(reread).toHaveBeenCalled();
    expect(text()).toContain(copy.notes.draft);
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
  });

  it("change a button alone, and never the one that stops messages", async () => {
    await open(draft);
    write = takes(draft);
    await change(1);
    type("See the app");
    await press(EDITING.save);
    const labels = ["See the app", "Stop these messages"];
    expect(sent[0]?.body).toMatchObject({ language: "en", text: "Hi {{1}}, thank you.", labels, revision: DRAFT });
    await change(2);
    expect(document.querySelector("textarea, input")).toBeNull();
  });

  it("say what is wrong with them, and stay in the box", async () => {
    await open(live);
    write = () => refused("invalid_request", 400, ["text.price"]);
    await change(0);
    type("Hi {first name}, only Rs. 500.");
    await press(EDITING.save);
    expect(text()).toContain(copy.errors.price);
    expect(document.querySelector("textarea")?.value).toContain("Rs. 500");
  });

  it("have who approved those going out now under them, and where those stand with WhatsApp", async () => {
    await open({ ...draft, going: { ...live.going, approved: KARAN } });
    expect(text()).toContain(copy.notApproved);
    expect(text()).toContain(copy.stands.draft[0]);
    await press(copy.versions.now);
    expect(text()).not.toContain(copy.notApproved);
    expect(text()).not.toContain(copy.stands.draft[0]);
    expect(text()).toContain(copy.by("Karan Sethi", KARAN.at));
    expect(text()).toContain(copy.stands.passed[0]);
  });

  it("stay in their box as the other language and the old words are read", async () => {
    await open(draft);
    await change(0);
    type("Hi {first name}, half a sentence");
    await press("Hindi");
    expect(document.querySelector("textarea")?.closest("[hidden]")).not.toBeNull();
    await press(copy.versions.now);
    await press(copy.versions.new);
    await press("English");
    expect(document.querySelector("textarea")?.value).toBe("Hi {first name}, half a sentence");
    expect(document.querySelector("textarea")?.closest("[hidden]")).toBeNull();
  });

  it("are asked about once before the drawer is left for the approval", async () => {
    await open(draft);
    await change(0);
    type("Hi {first name}, half a sentence");
    await press(copy.approve.title);
    expect(text()).toContain("The English you typed isn’t saved.");
    await press(copy.unsaved.no);
    expect(document.querySelector("textarea")?.value).toContain("half a sentence");
    await press(copy.approve.title);
    await press(copy.unsaved.yes);
    expect(buttonsOf(copy.approve.both)).toHaveLength(1);
  });

  it("are asked about once before the drawer is closed, which closes at once with nothing typed", async () => {
    await open(draft);
    await change(0);
    await press(CLOSE);
    expect(choose).toHaveBeenCalledExactlyOnceWith(null);
    choose.mockClear();
    type("Hi {first name}, half a sentence");
    await press(CLOSE);
    expect(choose).not.toHaveBeenCalled();
    await press(copy.unsaved.yes);
    expect(choose).toHaveBeenCalledExactlyOnceWith(null);
  });

  const escape = () =>
    act(async () => {
      const typing = document.querySelector("textarea, input");
      typing?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      await answered();
    });
  /** Back, as the browser's own, which lands a moment later. */
  const back = () =>
    act(async () => {
      const landed = new Promise((resolve) => {
        window.addEventListener("popstate", resolve, { once: true });
      });
      window.history.back();
      await landed;
      await answered();
    });

  it("are asked about before Escape puts them back, which it does at once with nothing typed", async () => {
    await open(draft);
    await change(0);
    await escape();
    expect(document.querySelector("textarea")).toBeNull();
    await change(0);
    type("Hi {first name}, half a sentence");
    await escape();
    expect(text()).toContain("The English you typed isn’t saved.");
    await press(copy.unsaved.no);
    expect(document.querySelector("textarea")?.value).toContain("half a sentence");
    await escape();
    await press(copy.unsaved.yes);
    expect(document.querySelector("textarea")).toBeNull();
    expect(choose).not.toHaveBeenCalled();
  });

  it("are not asked about by Escape in another box, where nothing is typed", async () => {
    await open(draft);
    await change(1);
    await change(0);
    const [words, label] = document.querySelectorAll<HTMLElement>("textarea, input");
    type("Hi {first name}, half a sentence");
    await act(async () => {
      label?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      await answered();
    });
    expect(text()).not.toContain(copy.unsaved.asks);
    expect(label?.isConnected).toBe(false);
    expect(words?.isConnected).toBe(true);
  });

  it("are asked about before Back leaves the page, but not while they are on their way", async () => {
    await open(draft);
    await change(0);
    type("Hi {first name}, half a sentence");
    await back();
    expect(text()).toContain("The English you typed isn’t saved.");
    await press(copy.unsaved.no);
    expect(document.querySelector("textarea")?.value).toContain("half a sentence");
    let answer: (response: Response) => void = () => undefined;
    write = () => new Promise<Response>((resolve) => (answer = resolve));
    await press(EDITING.save);
    await back();
    expect(text()).not.toContain(copy.unsaved.asks);
    await act(async () => {
      answer(Response.json({ message: draft }));
      await answered();
    });
    expect(choose).not.toHaveBeenCalled();
  });

  it("hold the languages, the versions and the foot while they are on their way", async () => {
    let answer: (response: Response) => void = () => undefined;
    await open(draft);
    await change(0);
    type("Hi {first name}, thank you all.");
    write = () => new Promise<Response>((resolve) => (answer = resolve));
    await press(EDITING.save);
    const foot = [copy.approve.title, copy.discard.button, REMOVE];
    const held = ["English", "Hindi", copy.versions.new, copy.versions.now, ...foot];
    const areHeld = () => held.map((name) => buttonsOf(name)[0]?.disabled);
    expect(areHeld()).toEqual(held.map(() => true));
    await act(async () => {
      answer(Response.json({ message: draft }));
      await answered();
    });
    expect(areHeld()).toEqual(held.map(() => false));
  });

  it("are sent over the words as they now stand, once refused as somebody changed them first", async () => {
    await open(draft);
    await change(0);
    type("Hi {first name}, thank you all.");
    kept = { ...draft, revision: LATER };
    write = () => refused("superseded", 409);
    await press(EDITING.save);
    expect(text()).toContain(copy.errors.superseded);
    write = takes(draft);
    await press(EDITING.save);
    expect(sent.map(({ body }) => body)).toMatchObject([{ revision: DRAFT }, { revision: LATER }]);
  });

  it.each([
    ["WhatsApp has them", { ...draft, standing: "with_whatsapp" as const }, copy.errors.template_awaiting],
    ["they were locked", { ...draft, locked: true }, copy.errors.not_changeable],
  ])("stay in their box, the reason under it, once %s meanwhile", async (_, now, says) => {
    await open(draft);
    await change(0);
    type("Hi {first name}, thank you all.");
    kept = now;
    write = () => refused("superseded", 409);
    await press(EDITING.save);
    expect(document.querySelector("textarea")?.value).toBe("Hi {first name}, thank you all.");
    expect(text()).toContain(says);
    // Nothing more can be saved: the box holds the words until it is closed, and then only reads.
    expect(buttonsOf(EDITING.save)[0]?.disabled).toBe(true);
    await press(EDITING.cancel);
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("stay in a button's box too, once WhatsApp has them meanwhile", async () => {
    await open(draft);
    await change(1);
    const box = document.querySelector("input");
    kept = { ...draft, standing: "with_whatsapp" };
    write = () => refused("superseded", 409);
    await press(EDITING.save);
    expect(box?.isConnected).toBe(true);
    expect(text()).toContain(copy.errors.template_awaiting);
  });

  it("cannot be changed while WhatsApp has them, or by nobody at all where the flow is locked", async () => {
    await open({ ...draft, standing: "with_whatsapp" });
    expect(buttonsOf(copy.approve.title)).toHaveLength(0);
    expect(buttonsOf(copy.discard.button)).toHaveLength(1);
    await change(0);
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("say that another flow locks them, where this one does not", async () => {
    await open({ ...live, locked: true });
    expect(text()).toContain(copy.lockedElsewhere);
    await open({ ...live, locked: true }, { isLocked: true });
    expect(text()).not.toContain(copy.lockedElsewhere);
  });

  it("offer nothing where the flow is locked", async () => {
    await open({ ...draft, locked: true });
    expect(buttonsOf(copy.approve.title)).toHaveLength(0);
    expect(buttonsOf(copy.discard.button)).toHaveLength(0);
    await change(0);
    expect(document.querySelector("textarea")).toBeNull();
  });
});

describe("a message's new words approved", () => {
  it("in both languages at once, by the words read", async () => {
    await open(draft);
    const passing = { ...NEW, approved: NEHA };
    write = takes({ ...draft, standing: "with_whatsapp", new: passing });
    await press(copy.approve.title);
    expect(text()).toContain("नमस्ते रोहन, धन्यवाद।");
    await press(copy.approve.both);
    expect(sent).toEqual([{ call: "POST /approve", body: { revision: DRAFT } }]);
    expect(text()).toContain(copy.notes.waits);
  });

  it("only once read again, where somebody changed them since", async () => {
    await open(draft);
    await press(copy.approve.title);
    kept = { ...draft, new: { ...NEW, hi: fresh("नमस्ते {{1}}, फिर मिलेंगे।", "ऐप खोलें", KARAN) }, revision: LATER };
    write = () => refused("superseded", 409);
    await press(copy.approve.both);
    expect(text()).toContain("changed the Hindi at 11:04 am. Read it again before you approve.");
    expect(text()).toContain("फिर मिलेंगे");
    write = takes({ ...kept, standing: "with_whatsapp" });
    await press(copy.approve.both);
    expect(sent[1]?.body).toEqual({ revision: LATER });
  });

  it.each([
    ["approved them first", { ...draft, standing: "with_whatsapp" as const }, copy.approve.approved],
    [
      "approved them first, and they go out",
      {
        ...live,
        going: {
          ...{ en: words("Hi {{1}}, thank you.", "Open the app"), hi: words("नमस्ते {{1}}, धन्यवाद।", "ऐप खोलें") },
          ...{ approved: KARAN, revision: LATER },
        },
      },
      copy.approve.approved,
    ],
    ["discarded them first", live, copy.approve.discarded],
    ["went back first", { ...live, going: { ...live.going, revision: LATER } }, copy.discard.moved],
  ])("no more once somebody else %s, and says so", async (_, now, says) => {
    await open(draft);
    await press(copy.approve.title);
    kept = now;
    write = () => refused("superseded", 409);
    await press(copy.approve.both);
    expect(text()).toContain(says);
    expect(buttonsOf(copy.approve.both)).toHaveLength(0);
  });

  it("not where a wait of the flow open denies them, which it names", async () => {
    await open({ ...draft, new: { ...NEW, en: fresh("Hi {{1}}, see you tomorrow.", "Open the app") } });
    await press(copy.approve.title);
    write = () => refused("invalid_request", 400, ["text.untrue"]);
    await press(copy.approve.both);
    expect(text()).toMatch(/says “tomorrow”, and now goes 3 days before .+\. Change its words or the wait\./);
  });

  it("not where another flow's wait denies them", async () => {
    await open(draft);
    await press(copy.approve.title);
    write = () => refused("invalid_request", 400, ["text.untrue"]);
    await press(copy.approve.both);
    expect(text()).toContain(copy.errors.untrue);
  });

  it("with a button's label under each version where it changed, and once where it did not", async () => {
    await open({ ...draft, new: { ...NEW, en: fresh("Hi {{1}}, thank you.", "See your visits") } });
    await press(copy.approve.title);
    const said = text();
    const at = (words: string) => said.indexOf(words);
    expect(at("See your visits")).toBeGreaterThan(at("Hi Rohan, thank you."));
    expect(at(copy.versions.now)).toBeGreaterThan(at("See your visits"));
    expect(at("Open the app")).toBeGreaterThan(at("Hi Rohan, all done."));
    expect(said.split("Stop these messages")).toHaveLength(3);
    expect(said.split("ऐप खोलें")).toHaveLength(2);
  });

  it("not before the Hindi is written", async () => {
    await open({ ...draft, new: { ...NEW, hi: null } });
    expect(buttonsOf(copy.approve.title)).toHaveLength(0);
    expect(text()).toContain(copy.approve.missing);
  });
});

describe("a message's new words discarded", () => {
  it("in both languages, once asked", async () => {
    await open(draft);
    write = takes(live);
    await press(copy.discard.button);
    expect(sent).toEqual([]);
    await press(copy.discard.button);
    expect(sent).toEqual([{ call: "POST /give-up", body: { revision: DRAFT } }]);
    expect(buttonsOf(copy.discard.button)).toHaveLength(0);
  });

  it("too late, once WhatsApp has passed them", async () => {
    await open({ ...draft, standing: "with_whatsapp" });
    kept = { ...live, going: { ...live.going, revision: LATER } };
    write = () => refused("superseded", 409);
    await press(copy.discard.button);
    await press(copy.discard.button);
    expect(text()).toContain(copy.discard.late);
  });
});

describe("words approved where none are sent to WhatsApp", () => {
  it.each([
    [false, copy.stands.stays[0], copy.stands.approved[0]],
    [true, copy.stands.approved[0], copy.stands.stays[0]],
  ])("are told as on their way only where they are sent: %s", async (submits, says, not) => {
    const texts = { en: { ...NEW.en, status: "approved" }, hi: { ...NEW.hi, status: "approved" } } as const;
    await open({ ...draft, standing: "approved", new: { ...NEW, ...texts }, submits } as MessageWords);
    expect(text()).toContain(says);
    expect(text()).not.toContain(not);
  });
});

describe("a message ops wrote whose first words are not passed", () => {
  const first: MessageWords = { ...draft, going: { en: null, hi: null, approved: null, revision: null } };

  it("may be approved, and offers no discarding and no test", async () => {
    await open(first);
    expect(buttonsOf(copy.approve.title)).toHaveLength(1);
    expect(buttonsOf(copy.discard.button)).toHaveLength(0);
    expect(buttonsOf(copy.test.title)).toHaveLength(0);
  });

  it("may only be discarded where nobody can read them", async () => {
    await open({ ...first, standing: "unreadable", new: null });
    expect(buttonsOf(copy.discard.button)).toHaveLength(1);
    expect(buttonsOf(copy.test.title)).toHaveLength(0);
  });

  it.each([
    ["text.visit_day", copy.errors.visit_day],
    ["text.link_space", copy.errors.link_space],
    ["labels.stop", copy.errors.stop],
  ])("say what is wrong where the server names %s", async (field, says) => {
    await open(first);
    write = () => refused("invalid_request", 400, [field]);
    await change(0);
    type("Hi {first name}, see you then.");
    await press(EDITING.save);
    expect(text()).toContain(says);
  });
});

describe("a message's words left for the ones before", () => {
  const [en, hi] = [live.going.en, live.going.hi];
  const older = { en: words("Hello {{1}}, your demo is done.", "Open the app"), hi: words("डेमो हो गया।", "ऐप खोलें") };
  const had: MessageWords = {
    ...live,
    history: [
      { en, hi, approved: NEHA },
      { ...older, approved: KARAN },
      { ...older, approved: null },
    ],
  };
  const use = () => [...document.querySelectorAll("button")].filter((each) => each.ariaLabel?.startsWith("Use the"));

  it("only the ones just before, once asked, in the language the drawer shows", async () => {
    await open(had);
    expect(text()).toContain("Hello {first name}, your demo is done.");
    expect(use()).toHaveLength(1);
    await press("Hindi");
    expect(text()).toContain("डेमो हो गया।");
    write = takes({ ...live, going: { ...live.going, revision: null }, history: had.history.slice(2) });
    await press(use()[0]?.ariaLabel ?? "");
    expect(sent).toEqual([]);
    await press(copy.history.yes);
    expect(sent).toEqual([{ call: "POST /go-back", body: { revision: GOING } }]);
    expect(text()).not.toContain(copy.history.title);
  });

  it("not once others go out, and says so", async () => {
    await open(had);
    write = () => refused("superseded", 409);
    await press(use()[0]?.ariaLabel ?? "");
    await press(copy.history.yes);
    expect(text()).toContain(copy.discard.moved);
  });

  it("not where a wait of the flow open denies the ones before, which it names", async () => {
    const said = { ...older, en: words("Hello {{1}}, see you today.", "Open the app") };
    await open({ ...had, history: [had.history[0], { ...said, approved: KARAN }].flatMap((each) => each ?? []) });
    write = () => refused("invalid_request", 400, ["text.untrue"]);
    await press(use()[0]?.ariaLabel ?? "");
    await press(copy.history.yes);
    expect(text()).toMatch(
      /The words before say “today”, and this message goes 3 days before .+\. Change its wait first\./,
    );
  });

  it("not where another flow's wait denies the ones before", async () => {
    await open(had);
    write = () => refused("invalid_request", 400, ["text.untrue"]);
    await press(use()[0]?.ariaLabel ?? "");
    await press(copy.history.yes);
    expect(text()).toContain(copy.history.untrueElsewhere);
  });

  it("not where the message is locked, whose history only reads", async () => {
    await open({ ...had, locked: true });
    expect(text()).toContain(copy.history.title);
    expect(use()).toHaveLength(0);
  });
});

describe("a test of the words going out", () => {
  const choose = (value: string) => {
    const box = document.querySelector("select");
    if (box === null) throw new Error("no select");
    act(() => {
      box.value = value;
      box.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("names who gets it and the words as read, never a number, and says so once sent", async () => {
    write = () => new Response(null, { status: 204 });
    await open(live);
    await press(copy.test.title);
    await press(copy.test.send);
    expect(text()).toContain(copy.test.missing);
    expect(sent).toEqual([]);
    choose("neha.kapoor@maneman.test");
    await press(copy.test.send);
    expect(sent).toEqual([
      { call: "POST /test", body: { to: "neha.kapoor@maneman.test", language: "en", going_revision: GOING } },
    ]);
    expect(text()).toContain(copy.test.sent("Neha Kapoor"));
  });

  it("says why it did not go", async () => {
    write = () => refused("number_in_use", 409);
    await open(live);
    await press(copy.test.title);
    choose("neha.kapoor@maneman.test");
    await press(copy.test.send);
    expect(text()).toContain(copy.test.errors.number_in_use);
  });

  it("says each reason it did not go in words of its own", () => {
    const { errors } = copy.test;
    const reasons = [
      { code: "invalid_request", fields: ["to"] },
      { code: "invalid_request", fields: ["language"] },
      ...["number_in_use", "template_awaiting", "not_ready", "not_changeable", "not_found"].map((code) => ({ code })),
      ...["unavailable", "whatsapp_unavailable", "unconfirmed"].map((code) => ({ code })),
    ].map((failure) => errorText(errors, { ok: false, ...failure } as Parameters<typeof errorText>[1]));
    expect(new Set([...reasons, errors.unknown]).size).toBe(reasons.length + 1);
  });

  it("closes over the words read again, once they changed since", async () => {
    await open(live);
    await press(copy.test.title);
    choose("neha.kapoor@maneman.test");
    kept = { ...live, going: { ...live.going, en: words("Hi {{1}}, see you.", "Open the app"), revision: LATER } };
    write = () => refused("superseded", 409);
    await press(copy.test.send);
    expect(buttonsOf(copy.test.send)).toHaveLength(0);
    expect(text()).toContain(copy.test.moved);
    expect(text()).toContain("Hi Rohan, see you.");
    await press(copy.test.title);
    await press("Cancel");
    expect(text()).not.toContain(copy.test.moved);
  });

  it("goes in no language WhatsApp has not passed", async () => {
    const languages = () => [...(document.querySelectorAll("select")[1]?.options ?? [])].map((each) => each.text);
    await open(live);
    await press(copy.test.title);
    expect(languages()).toEqual(["English", "Hindi"]);
    await press("Cancel");
    await open(live, { hi_approved: false });
    await press(copy.test.title);
    expect(languages()).toEqual(["English"]);
  });

  it("has no one to go to while nobody has a mobile, and is not offered over words not passed", async () => {
    testers = [];
    await open(live);
    await press(copy.test.title);
    expect(text()).toContain(copy.test.nobody);
    expect(buttonsOf(copy.test.send)).toEqual([]);
    await open(draft);
    expect(buttonsOf(copy.test.title)).toEqual([]);
  });
});
