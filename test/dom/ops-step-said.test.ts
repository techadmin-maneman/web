// A step's words in its drawer, by WhatsApp or by phone alike (apps/ops/src/flows/said.ts): changed where they read, the
// new ones beside those going out, approved in both languages at once, and tried on the team. Every name is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { said as copy } from "../../apps/ops/src/content/said.ts";
import { Approval } from "../../apps/ops/src/flows/Approval.tsx";
import {
  detailsRefusal,
  keptFrom,
  typedFrom,
  writtenOver,
  type Detail,
  type StepSaid,
} from "../../apps/ops/src/flows/said.ts";
import { SaidTop } from "../../apps/ops/src/flows/SaidTop.tsx";
import { SendTest } from "../../apps/ops/src/flows/SendTest.tsx";
import { FormDrawer } from "../../packages/ui/FormDrawer.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const NAME: Detail = { mark: "{{1}}", name: "first name", en: "Rohan", hi: "रोहन" };
const FRIEND: Detail = { mark: "{{2}}", name: "friend’s name", en: "Karan", hi: "करण" };
const OLD = { en: "Hi {{1}}, all done.", hi: "नमस्ते {{1}}, काम हो गया।" };
const NEW = { en: "Hi {{1}}, thank you.", hi: "नमस्ते {{1}}, धन्यवाद।" };

const LIVE: StepSaid = {
  look: "read",
  details: [NAME],
  longest: 550,
  now: OLD,
  next: null,
  changed: { en: false, hi: false },
  noHindi: "No Hindi yet",
  note: null,
  keep: () => Promise.resolve(null),
};
const DRAFT: StepSaid = { ...LIVE, next: NEW, changed: { en: true, hi: true } };

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const draw = (element: ReactElement) => {
  act(() => {
    root.render(element);
  });
};
/** In a drawer, as the console has them: there a value's box opens in its row's place. */
const drawWords = (said: StepSaid) => {
  draw(
    createElement(FormDrawer, {
      title: "After the demo",
      onClose: vi.fn(),
      children: createElement(SaidTop, { said }),
    }),
  );
};
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const buttonOf = (words: string) =>
  buttons().find((each) => each.textContent === words || each.getAttribute("aria-label") === words);
const press = async (words: string) => {
  const button = buttonOf(words);
  if (button === undefined) throw new Error(`no button "${words}"`);
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
};
/** Sets a box as typing in it does. */
const fill = (box: HTMLTextAreaElement | HTMLSelectElement | null, value: string) => {
  if (box === null) throw new Error("no box");
  act(() => {
    Reflect.set(Object.getPrototypeOf(box) as object, "value", value, box);
    box.dispatchEvent(new Event(box instanceof HTMLTextAreaElement ? "input" : "change", { bubbles: true }));
  });
};
const box = () => document.querySelector("textarea");
const openWords = async () => {
  const change = buttons().find((each) => (each.getAttribute("aria-label") ?? each.textContent).startsWith("Change"));
  if (change === undefined) throw new Error("the words cannot be changed");
  await act(async () => {
    change.click();
    await Promise.resolve();
  });
};

describe("what a step's words fill in", () => {
  it("is typed by its name and kept by its mark, however its name is typed", () => {
    expect(typedFrom("Hi {{1}}, {{2}} is in.", [NAME, FRIEND])).toBe("Hi {first name}, {friend’s name} is in.");
    expect(keptFrom("Hi {First  name}, { friend's name } is in.", [NAME, FRIEND])).toBe("Hi {{1}}, {{2}} is in.");
  });

  it.each([
    ["Hi, thank you.", "Keep {first name}."],
    ["Hi {{1}} and {{1}}.", "Say {first name} only as often as before."],
    ["Hi {{1}} {last name}.", "Take out “{last name}”. Nothing fills it in."],
    ["Hi {{1}} {{7}}.", "Take out “{{7}}”. Nothing fills it in."],
    ["Hi {{1}} {last", "Take out “{last”. Nothing fills it in."],
    ["Hi {{1}}.", null],
  ])("refuses %s where it is not what the words before had", (kept, why) => {
    expect(detailsRefusal(kept, OLD.en, [NAME])).toBe(why);
  });
});

describe("a step's first words", () => {
  const details = [NAME, FRIEND];
  const first: StepSaid = {
    ...LIVE,
    details,
    now: { en: null, hi: null },
    next: { en: "Hi {{1}}, {{2}} is in.", hi: null },
  };

  it("say any of its details or none, whichever they said before", async () => {
    const keep = vi.fn(() => Promise.resolve(null));
    drawWords({ ...first, keep });
    await openWords();
    fill(box(), "Hi, thank you.");
    // Each is offered back, though neither is asked for.
    for (const { name } of details) expect(buttonOf(`Add ${name}`)).toBeDefined();
    await press(EDITING.save);
    expect(keep).toHaveBeenCalledWith("en", "Hi, thank you.");
    expect(detailsRefusal("Hi {{1}} and {{1}}.", writtenOver(first, "en"), details)).toBeNull();
    expect(detailsRefusal("Hi {last name}.", writtenOver(first, "en"), details)).toContain("last name");
  });

  it("hold the Hindi to what the English says", () => {
    expect(detailsRefusal("नमस्ते {{1}}।", writtenOver(first, "hi"), details)).toBe("Keep {friend’s name}.");
  });
});

describe("a step's words in its drawer", () => {
  it("reads as the client gets it, and keeps what is typed with its details by their marks", async () => {
    const keep = vi.fn(() => Promise.resolve(null));
    drawWords({ ...LIVE, keep });
    expect(document.body.textContent).toContain("Hi Rohan, all done.");
    await openWords();
    expect(box()?.value).toBe("Hi {first name}, all done.");
    fill(box(), "Hi {first name}, see you.");
    await press(EDITING.save);
    expect(keep).toHaveBeenCalledWith("en", "Hi {{1}}, see you.");
  });

  it("offers a detail back once it is taken out, and keeps nothing without it", async () => {
    const keep = vi.fn(() => Promise.resolve(null));
    drawWords({ ...LIVE, keep });
    await openWords();
    expect(buttonOf("Add first name")).toBeUndefined();
    fill(box(), "Hi, see you.");
    await press(EDITING.save);
    expect(document.body.textContent).toContain("Keep {first name}.");
    expect(keep).not.toHaveBeenCalled();
    await press("Add first name");
    expect(box()?.value).toContain("{first name}");
  });

  it("changes the new words, and only reads the ones going out while there are new ones", async () => {
    drawWords(DRAFT);
    expect(document.body.textContent).toContain("Hi Rohan, thank you.");
    await openWords();
    await press(EDITING.cancel);
    await press(copy.versions.now);
    expect(document.body.textContent).toContain("Hi Rohan, all done.");
    await expect(openWords()).rejects.toThrow("cannot be changed");
    await press(copy.languages.hi);
    expect(document.body.textContent).toContain("नमस्ते रोहन, काम हो गया।");
  });

  it("only reads for someone who may not change it", async () => {
    drawWords({ ...DRAFT, keep: null });
    await expect(openWords()).rejects.toThrow("cannot be changed");
  });

  it("says a call's words as lines, not as a chat's bubble", () => {
    drawWords({ ...LIVE, look: "heard", now: { en: "Hello {{1}}?\nBye.", hi: null } });
    expect(document.body.textContent).toContain("Hello Rohan?");
  });
});

describe("the approval", () => {
  const asked = (steps: readonly StepSaid[], more: Partial<Parameters<typeof Approval>[0]> = {}) => {
    const onApprove = vi.fn();
    const props = { name: "After the demo", moved: null, busy: false, refusal: null, onApprove, onClose: vi.fn() };
    const named = steps.map((said, at) => ({ id: String(at), name: `Step ${String(at)}`, said }));
    draw(createElement(Approval, { ...props, steps: named, ...more }));
    return onApprove;
  };
  const drawer = () => document.querySelector("dialog")?.textContent ?? "";

  it("shows both languages, the new words over the ones going out", async () => {
    const onApprove = asked([DRAFT]);
    for (const words of ["Hi Rohan, thank you.", "Hi Rohan, all done.", "धन्यवाद", "काम हो गया"])
      expect(drawer()).toContain(words);
    await press(copy.approve.both);
    expect(onApprove).toHaveBeenCalledOnce();
  });

  it("says which language is not changed", () => {
    asked([{ ...DRAFT, next: { ...NEW, hi: OLD.hi }, changed: { en: true, hi: false } }]);
    expect(drawer()).toContain(copy.approve.unchanged);
  });

  it("cannot be given while a language is not written", () => {
    asked([{ ...DRAFT, next: { ...NEW, hi: null } }]);
    expect(drawer()).toContain(copy.approve.missing);
    expect(buttonOf(copy.approve.both)).toBeUndefined();
  });

  it("is one for a message and a call together", () => {
    asked([DRAFT, { ...DRAFT, look: "heard" }]);
    expect(drawer()).toContain("Step 0WhatsApp");
    expect(drawer()).toContain("Step 1Call");
    const headings = [...document.querySelectorAll("dialog :is(h3, h4)")].map((each) => each.tagName);
    expect(headings).toEqual(["H3", "H4", "H4", "H3", "H4", "H4"]);
    expect(buttonOf(copy.approve.all)).toBeDefined();
  });
});

describe("a test", () => {
  const ask = (why: string | null) => {
    const send = vi.fn(() => Promise.resolve(why));
    const onSent = vi.fn();
    const people = [["s1", "Neha Kapoor"]] as const;
    const languages = ["en", "hi"] as const;
    draw(createElement(SendTest, { name: "After the demo", people, languages, send, onSent, onClose: vi.fn() }));
    return { send, onSent };
  };
  const [to, language] = [0, 1].map((at) => () => document.querySelectorAll("select")[at] ?? null);

  it("goes to nobody until one of the team is chosen", async () => {
    const { send } = ask(null);
    await press(copy.test.send);
    expect(document.body.textContent).toContain(copy.test.missing);
    expect(send).not.toHaveBeenCalled();
  });

  it("goes to who is chosen, in the language chosen", async () => {
    const { send, onSent } = ask(null);
    fill(to?.() ?? null, "s1");
    fill(language?.() ?? null, "hi");
    await press(copy.test.send);
    expect(send).toHaveBeenCalledWith("s1", "hi");
    expect(onSent).toHaveBeenCalledWith("Neha Kapoor");
  });

  it("says why it did not go, its boxes as they were", async () => {
    const { onSent } = ask("WhatsApp didn’t take it. Try again.");
    fill(to?.() ?? null, "s1");
    await press(copy.test.send);
    expect(document.body.textContent).toContain("WhatsApp didn’t take it. Try again.");
    expect(to?.()?.value).toBe("s1");
    expect(onSent).not.toHaveBeenCalled();
  });
});
