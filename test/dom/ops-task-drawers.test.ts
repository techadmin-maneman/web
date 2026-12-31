// A task given to someone, and a task closed with why, each in a drawer over the task's own, for every kind of task
// (apps/ops/src/tasks/TaskActions.tsx). A failed refund's closes only once some of it was sent, for the sum on screen
// (docs/decisions/0434-task-exits.md). Every name and amount is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskActions } from "../../apps/ops/src/tasks/TaskActions.tsx";
import { closeWords } from "../../apps/ops/src/tasks/task-closing.ts";
import { putBack, saveFresh, type Task } from "../../apps/ops/src/api.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { SAID } from "../../packages/ui/words.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import {
  CLOSABLE_TASK_GROUPS,
  isClosedByHand,
  isClosedInWords,
  TASK_GROUPS,
  type TaskGroup,
} from "../../src/policy/tasks.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const ID = "96000000-0000-4000-8000-000000000071";
const ANIL = "anil@maneman.in";
const PRIYA = "priya@maneman.in";
const SUBJECT = "Manoj Iyer";
const refund = tasks.close.refundLeft;

const REFUND_LEFT = {
  group: "payment_to_refund",
  why: "refund_failed",
  amount: 200_000,
  payment: "pay_Q2fail",
  failed: { amount: 500_000, at: "2027-09-16T07:30:00.000Z" },
  sent: { amount: 300_000, at: "2027-09-20T07:30:00.000Z" },
} as const;

const taskOf = (facts: Task["facts"]): Task => ({
  id: ID,
  person: { id: "22000000-0000-4000-8000-000000000030", name: SUBJECT },
  facts,
  detail: null,
  since: "2027-09-16T07:30:00.000Z",
  due: "2027-09-17T07:30:00.000Z",
  owner: null,
});

/** A task of the group: its drawers read nothing else of its facts, but a refund's. */
const oneOf = (group: TaskGroup): Task =>
  taskOf(group === "payment_to_refund" ? REFUND_LEFT : ({ group } as Task["facts"]));

drawMessages(oneUndo(putBack, saveFresh));

let page: HTMLDivElement;
let root: Root;
let sent: { path: string; body: unknown }[];
let refusal: { status: number; code: string } | null;
/** Whose the task is once handed back: nobody's, but for a lead's. */
let staysWith: string | null;
const onOwner = vi.fn();
const onClosed = vi.fn();

const drawer = () => document.querySelector("dialog");
const buttonIn = (within: ParentNode | null, text: string) =>
  [...(within?.querySelectorAll("button") ?? [])].find((each) => each.textContent.trim() === text);
const opener = (label: string) => buttonIn(page, `${label} · ${SUBJECT}`);

function boxOf(label: string): HTMLSelectElement | HTMLTextAreaElement | null {
  const field = [...document.querySelectorAll("label")].find((each) => each.textContent.trim() === label);
  return field === undefined ? null : document.querySelector(`#${CSS.escape(field.htmlFor)}`);
}

function fill(label: string, value: string) {
  const box = boxOf(label);
  if (box === null) throw new Error(`no box ${label}`);
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box) as object, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event(box instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

async function press(button: HTMLButtonElement | undefined) {
  if (button === undefined) throw new Error("no such button");
  await act(async () => {
    button.click();
    // The drawer is loaded as it is first opened.
    await vi.dynamicImportSettled();
    await answered();
  });
}

function show(task: Task) {
  act(() => {
    root.render(
      createElement(TaskActions, {
        key: task.facts.group,
        ...{ group: task.facts.group, task, subject: SUBJECT, owner: null, me: null, staff: [ANIL] },
        ...{ mayOwn: true, closable: true, onOwner, onClosed },
      }),
    );
  });
}

beforeEach(() => {
  openDialogsAsJsdomCan();
  sent = [];
  [refusal, staysWith] = [null, null];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://ops.maneman.test").pathname;
      if (path.endsWith("/pieces"))
        return Promise.resolve(Response.json({ pieces: [], theirs: [], failure_reasons: [] }));
      const body = JSON.parse(init?.body as string) as { owner?: string };
      sent.push({ path, body });
      if (refusal !== null) {
        const error = { code: refusal.code, request_id: "r" };
        return Promise.resolve(Response.json({ error }, { status: refusal.status }));
      }
      return Promise.resolve(
        path.endsWith("/close")
          ? new Response(null, { status: 204 })
          : Response.json({ owner: body.owner ?? staysWith }),
      );
    }),
  );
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
  vi.clearAllMocks();
});

describe("a press that was refused", () => {
  it("is not offered again once the task is being given to someone", async () => {
    act(() => {
      root.render(
        createElement(TaskActions, {
          ...{
            group: "recall_call",
            task: oneOf("recall_call"),
            subject: SUBJECT,
            owner: null,
            me: ANIL,
            staff: [ANIL],
          },
          ...{ mayOwn: true, closable: true, onOwner, onClosed },
        }),
      );
    });
    refusal = { status: 503, code: "unavailable" };
    await press(opener(tasks.owner.take));
    expect(document.querySelector("[data-messages] [role=alert]")?.textContent).toContain(SUBJECT);
    await press(opener(tasks.owner.give));
    expect(document.querySelector("[data-messages] [role=alert]")).toBeNull();
  });
});

describe("whose a task is", () => {
  const showOwned = (owner: string | null, me = ANIL) => {
    act(() => {
      root.render(
        createElement(TaskActions, {
          ...{ group: "recall_call", task: oneOf("recall_call"), subject: SUBJECT, owner, me, staff: [ANIL, PRIYA] },
          ...{ mayOwn: true, closable: true, onOwner, onClosed },
        }),
      );
    });
  };
  const said = () => document.querySelector("[data-messages]")?.textContent ?? "";
  const bodies = () => sent.map((each) => each.body);

  it("is taken and handed back only while it is whose the page shows", async () => {
    showOwned(PRIYA);
    await press(opener(tasks.owner.take));
    expect(said()).toContain(SAID.saved);
    showOwned(ANIL);
    await press(opener(tasks.owner.handBack));
    expect(bodies()).toEqual([
      { owner: ANIL, was: PRIYA },
      { owner: null, was: ANIL },
    ]);
  });

  it("is not sent again where someone changed it first", async () => {
    refusal = { status: 409, code: "superseded" };
    showOwned(null);
    await press(opener(tasks.owner.take));
    expect(onOwner).not.toHaveBeenCalled();
    expect(buttonIn(document, SAID.again)).toBeUndefined();
  });

  it("handed back and still theirs, as a lead’s is its Growth owner’s, says nothing", async () => {
    staysWith = ANIL;
    showOwned(ANIL);
    await press(opener(tasks.owner.handBack));
    expect(onOwner).toHaveBeenCalledWith(ANIL);
    expect(said()).not.toContain(SAID.saved);
  });

  it("given to someone, is put back by Undo while it is still theirs", async () => {
    showOwned(PRIYA, "someone@maneman.in");
    await press(opener(tasks.owner.give));
    await press(buttonIn(drawer(), tasks.owner.save));
    expect(drawer()).toBeNull();
    await press(buttonIn(document, SAID.undo));
    expect(bodies()).toEqual([
      { owner: ANIL, was: PRIYA },
      { owner: PRIYA, was: ANIL },
    ]);
  });

  it("Undo says so where someone else has it since", async () => {
    showOwned(PRIYA, "someone@maneman.in");
    await press(opener(tasks.owner.give));
    await press(buttonIn(drawer(), tasks.owner.save));
    refusal = { status: 409, code: "superseded" };
    await press(buttonIn(document, SAID.undo));
    expect(said()).toContain(`${SUBJECT}: ${tasks.owner.errors.superseded}`);
  });
});

describe("a task’s own drawers", () => {
  it.each(TASK_GROUPS)("gives a %s task to someone", async (group) => {
    show(oneOf(group));
    await press(opener(tasks.owner.give));
    expect(drawer()?.textContent).toContain(tasks.owner.title);
    expect(drawer()?.textContent).toContain(SUBJECT);
    await press(buttonIn(drawer(), tasks.owner.save));
    expect(sent).toEqual([{ path: `/api/tasks/${group}/${ID}/owner`, body: { owner: ANIL, was: null } }]);
    expect(onOwner).toHaveBeenCalledWith(ANIL);
    expect(drawer()).toBeNull();
  });

  it.each(CLOSABLE_TASK_GROUPS.filter((group) => group !== "payment_to_refund" && isClosedInWords(group)))(
    "closes a %s task with why",
    async (group) => {
      show(oneOf(group));
      const words = closeWords(group);
      await press(opener(words.open));
      // Pressed with no reason, it sends nothing and marks the box.
      await press(buttonIn(drawer(), tasks.close.confirm));
      expect(sent).toEqual([]);
      expect(boxOf(words.label)?.getAttribute("aria-invalid")).toBe("true");
      fill(words.label, "  Settled on a call. ");
      await press(buttonIn(drawer(), tasks.close.confirm));
      expect(sent).toEqual([{ path: `/api/tasks/${group}/${ID}/close`, body: { reason: "Settled on a call." } }]);
      expect(onClosed).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["an erasure’s leftovers", oneOf("erasure_follow_up")],
    ["a call nobody can say whose it was", { ...oneOf("call_not_known"), person: null }],
  ])("closes %s with no words asked", async (_, task) => {
    show(task);
    const { open } = tasks.close.erasureFollowUp;
    await press(opener(open));
    expect(drawer()?.querySelector("textarea, select")).toBeNull();
    await press(buttonIn(drawer(), tasks.close.confirm));
    expect(sent).toEqual([{ path: `/api/tasks/${task.facts.group}/${ID}/close`, body: { reason: open } }]);
  });

  it("offers no Close on a group that closes only by doing its thing", () => {
    for (const group of TASK_GROUPS) {
      show(oneOf(group));
      const closes =
        (CLOSABLE_TASK_GROUPS as readonly string[]).includes(group) &&
        isClosedByHand({ group, person: oneOf(group).person });
      expect([group, page.querySelectorAll("button").length]).toEqual([group, closes ? 2 : 1]);
    }
  });
});

describe("closing what a failed refund left to send", () => {
  it("offers no Close while nothing was sent since it failed", () => {
    show(taskOf({ ...REFUND_LEFT, amount: 500_000, sent: null }));
    expect(opener(refund.open)).toBeUndefined();
    expect(opener(tasks.owner.give)).toBeDefined();
  });

  it("closes it as agreed for less, with the sum that was on screen", async () => {
    show(taskOf(REFUND_LEFT));
    await press(opener(refund.open));
    expect(drawer()?.textContent).toContain(tasks.formSub(SUBJECT, tasks.notSent(rupees(200_000))));
    await press(buttonIn(drawer(), tasks.close.confirm));
    expect(sent).toEqual([]);
    expect(boxOf(refund.label)?.getAttribute("aria-invalid")).toBe("true");
    fill(refund.label, refund.agreed);
    expect(boxOf(refund.ownWords)).toBeNull();
    await press(buttonIn(drawer(), tasks.close.confirm));
    expect(sent).toEqual([]);
    await press(buttonIn(document, refund.yes));
    expect(sent.map((each) => each.body)).toEqual([{ reason: refund.agreed, left: 200_000 }]);
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it("asks for Finance’s own words for any other reason, and keeps them while another is looked at", async () => {
    show(taskOf(REFUND_LEFT));
    await press(opener(refund.open));
    fill(refund.label, "own");
    await press(buttonIn(drawer(), tasks.close.confirm));
    expect(sent).toEqual([]);
    // The box still empty is the one marked, not the choice made.
    expect(boxOf(refund.ownWords)?.getAttribute("aria-invalid")).toBe("true");
    expect(boxOf(refund.label)?.getAttribute("aria-invalid")).toBeNull();
    fill(refund.ownWords, "Kept for the next visit.");
    fill(refund.label, refund.agreed);
    fill(refund.label, "own");
    await press(buttonIn(drawer(), tasks.close.confirm));
    await press(buttonIn(document, refund.yes));
    expect(sent.map((each) => each.body)).toEqual([{ reason: "Kept for the next visit.", left: 200_000 }]);
  });

  it.each([
    [404, "not_found", "terms_changed"],
    [409, "terms_changed", "not_found"],
  ] as const)("says what changed meanwhile on %i %s, never as on %s", async (status, code, other) => {
    refusal = { status, code };
    show(taskOf(REFUND_LEFT));
    await press(opener(refund.open));
    fill(refund.label, refund.agreed);
    await press(buttonIn(drawer(), tasks.close.confirm));
    await press(buttonIn(document, refund.yes));
    expect(drawer()?.textContent).toContain(refund.errors[code]);
    expect(drawer()?.textContent).not.toContain(refund.errors[other]);
    expect(onClosed).not.toHaveBeenCalled();
  });
});
