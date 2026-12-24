// A message's drawer on its flow's page (apps/ops/src/flows/MessageDrawer.tsx), against the API's own contract: what each
// change, approval and discarding names, and what is said where somebody or WhatsApp came first. Every word is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { said as copy } from "../../apps/ops/src/content/said.ts";
import type { FlowPage } from "../../apps/ops/src/flows/flow-view.ts";
import { MessageDrawer } from "../../apps/ops/src/flows/MessageDrawer.tsx";
import type { MessageWords } from "../../apps/ops/src/flows/message-said.ts";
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
let write: () => Response;
/** Who on the team has a mobile. */
let testers: string[];
const reread = vi.fn(() => Promise.resolve());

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

const open = async (message: MessageWords) => {
  kept = message;
  const shown = { flow: { name: "After the demo" }, reread, choose: vi.fn() } as unknown as FlowPage;
  const said = { template: "after_demo_v1", approved: true, hi_approved: true } as FlowPage["flow"]["messages"][number];
  await act(async () => {
    root.render(
      createElement(MessageDrawer, {
        ...{ page: shown, said, title: "Follow-up", above: null, remove: undefined },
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

  it("cannot be changed while WhatsApp has them, or by nobody at all where the flow is locked", async () => {
    await open({ ...draft, standing: "with_whatsapp" });
    expect(buttonsOf(copy.approve.title)).toHaveLength(0);
    expect(buttonsOf(copy.discard.button)).toHaveLength(1);
    await change(0);
    expect(document.querySelector("textarea")).toBeNull();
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
