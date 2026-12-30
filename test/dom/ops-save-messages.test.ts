// Saves in the console that change a list or close a drawer, each said once at the window's foot (packages/ui/say.ts):
// a client's note and alert, one task done or told by phone, tasks changed together, a technician let in, and what a move on the dispatch board did, but
// for a call still to make, which stays over the board. Every name and number is made up.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientAlerts } from "../../apps/ops/src/clients/ClientAlerts.tsx";
import { StaffNotes } from "../../apps/ops/src/clients/StaffNotes.tsx";
import { clientAlerts, staffNotes } from "../../apps/ops/src/content/client-notes.ts";
import { dispatch, tasks } from "../../apps/ops/src/content.ts";
import { LetIn } from "../../apps/ops/src/dispatch/LetIn.tsx";
import { NoticeLine } from "../../apps/ops/src/dispatch/NoticeLine.tsx";
import { useOver } from "../../apps/ops/src/dispatch/over.ts";
import { BulkActions } from "../../apps/ops/src/tasks/BulkActions.tsx";
import { CallAboutMove } from "../../apps/ops/src/tasks/CallAboutMove.tsx";
import { StaffTaskDone } from "../../apps/ops/src/tasks/StaffTaskDone.tsx";
import { SAID, states, withoutRetry } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

drawMessages();

const CLIENT = "11111111-1111-4111-8111-111111111111";
const WRITTEN_AT = "2026-10-12T06:00:00.000Z";
const NOTE = {
  id: "22222222-2222-4222-8222-222222222222",
  body: "Prefers mornings.",
  written_by: "priya@maneman.in",
  written_at: WRITTEN_AT,
};
const ALERT = {
  id: "33333333-3333-4333-8333-333333333333",
  body: "Allergic to latex.",
  written_at: WRITTEN_AT,
  raised_by: { kind: "staff", staff: "priya@maneman.in" },
};

let page: HTMLElement;
let root: Root;
let sent: string[];
let answers: Map<string, () => Response>;

const refused = (status: number, code: string) => () =>
  Response.json({ error: { code, request_id: "request-1" } }, { status });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  sent = [];
  answers = new Map();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: { method?: string }) => {
      const call = `${init?.method ?? "GET"} ${new URL(url, "https://ops.maneman.test").pathname}`;
      if (!call.startsWith("GET")) sent.push(call);
      return Promise.resolve((answers.get(call) ?? refused(503, "unavailable"))());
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
});

async function show(screen: ReactNode) {
  act(() => {
    root.render(screen);
  });
  await answered();
}

const button = (label: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === label);

async function press(label: string) {
  const pressed = button(label);
  if (pressed === undefined) throw new Error(`No button ${label}`);
  act(() => {
    pressed.click();
  });
  await answered();
}

/** The words of each message at the window's foot, by whether a screen reader is told it as an alert. */
const messages = (role: "status" | "alert") =>
  [...document.querySelectorAll(`[role="${role}"]`)]
    .filter((each) => !page.contains(each) && each.textContent !== "")
    .map((each) => each.textContent);

function fill(words: string) {
  const box = document.querySelector("textarea");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, words);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("a client's note", () => {
  const notes = `/api/clients/${CLIENT}/notes`;

  it("says it was saved once changed, and removed once taken off", async () => {
    answers.set(`GET ${notes}`, () => Response.json({ notes: [NOTE] }));
    answers.set(`POST ${notes}`, () =>
      Response.json({ notes: [{ ...NOTE, body: "Prefers evenings." }] }, { status: 201 }),
    );
    answers.set(`POST ${notes}/${NOTE.id}/take-off`, () => Response.json({ notes: [] }));
    await show(createElement(StaffNotes, { clientId: CLIENT }));
    await press(staffNotes.change);
    fill("Prefers evenings.");
    await press(staffNotes.save);
    expect(messages("status")).toEqual([SAID.saved]);

    await press(staffNotes.takeOff);
    expect(messages("status")).toEqual([SAID.removed]);
    expect(page.textContent).toContain(staffNotes.none);
  });

  it("stays where taking it off was refused, which is said with the way to try again", async () => {
    answers.set(`GET ${notes}`, () => Response.json({ notes: [NOTE] }));
    await show(createElement(StaffNotes, { clientId: CLIENT }));
    await press(staffNotes.takeOff);
    expect(messages("alert").join()).toContain(withoutRetry(staffNotes.errors.unknown, states.retry));
    expect(page.textContent).toContain(NOTE.body);

    answers.set(`POST ${notes}/${NOTE.id}/take-off`, () => Response.json({ notes: [] }));
    await press(SAID.again);
    expect(messages("alert")).toEqual([]);
    expect(messages("status")).toEqual([SAID.removed]);
    expect(sent).toHaveLength(2);
  });
});

const TASK = "44444444-4444-4444-8444-444444444444";
const WRITTEN = "Count the Gurgaon stockroom";
const PRESSES = {
  "a written task done": {
    call: `POST /api/tasks/staff/${TASK}/done`,
    done: () => new Response(null, { status: 204 }),
    label: tasks.write.doneLabel(WRITTEN),
    screen: (gone: () => void) =>
      createElement(StaffTaskDone, { task: { id: TASK, detail: WRITTEN }, onDone: gone } as unknown as Parameters<
        typeof StaffTaskDone
      >[0]),
  },
  "a move told by phone": {
    call: `POST /api/dispatch/moves/${TASK}/told`,
    done: () => Response.json({ told: true }),
    label: `${tasks.call.told} · Rohan Bhalla`,
    screen: (gone: () => void) =>
      createElement(CallAboutMove, {
        ...{ group: "untold_move", subject: "Rohan Bhalla", onTold: gone },
        task: { id: TASK, person: { mobile: "+919810000003" }, facts: { group: "untold_move" } },
      } as unknown as Parameters<typeof CallAboutMove>[0]),
  },
};

for (const [what, { call, done, label, screen }] of Object.entries(PRESSES))
  it(`says ${what} was saved once its answer is in, and never of one refused`, async () => {
    const gone = vi.fn();
    await show(screen(gone));
    const pressed = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    act(() => {
      pressed?.click();
    });
    await answered();
    expect(messages("status")).toEqual([]);
    expect(messages("alert")).toHaveLength(1);

    answers.set(call, done);
    await press(SAID.again);
    expect(messages("status")).toEqual([SAID.saved]);
    expect(messages("alert")).toEqual([]);
    expect([gone.mock.calls.length, sent]).toEqual([1, [call, call]]);
  });

it("says an alert was removed, or why it is still on", async () => {
  const alerts = `/api/clients/${CLIENT}/alerts`;
  answers.set(`GET ${alerts}`, () => Response.json({ alerts: [ALERT] }));
  await show(createElement(ClientAlerts, { clientId: CLIENT }));
  await press(clientAlerts.takeOff);
  expect(messages("alert").join()).toContain(withoutRetry(clientAlerts.errors.unknown, states.retry));
  expect(page.textContent).toContain(ALERT.body);

  answers.set(`POST ${alerts}/${ALERT.id}/take-off`, () => Response.json({ alerts: [] }));
  await press(SAID.again);
  expect(messages("status")).toEqual([SAID.removed]);
});

it("closes the drawer once a technician is let in, and says so", async () => {
  const visit = "44444444-4444-4444-8444-444444444444";
  const closed = vi.fn();
  answers.set(`POST /api/visits/${visit}/let-in`, () => Response.json({ let_in: true }));
  await show(createElement(LetIn, { visitId: visit, technician: "Imran Qureshi", onClose: closed }));
  fill("The pin is at the gate");
  await press(dispatch.letIn.confirm);
  expect(closed.mock.calls).toEqual([[true]]);
  expect(messages("status")).toEqual([dispatch.letIn.done("Imran Qureshi")]);
});

describe("tasks changed together", () => {
  type Rows = Parameters<typeof BulkActions>[0]["rows"];
  const ME = "ops@localhost";
  const rows = ["1", "2"].map((n) => ({ group: "partial_visit", task: { id: `task-${n}` } })) as unknown as Rows;
  const chosen = (kept: string[][], cleared: () => void) =>
    createElement(BulkActions, {
      rows,
      actingOn: () =>
        ({ me: ME, staff: [ME], owner: null, mayOwn: true, closable: false, onOwner: () => undefined }) as never,
      onClear: cleared,
      onKeep: (keys: readonly string[]) => kept.push([...keys]),
    });
  const owner = (n: string) => `PUT /api/tasks/partial_visit/task-${n}/owner`;

  it("says how many were done", async () => {
    const cleared = vi.fn();
    for (const n of ["1", "2"]) answers.set(owner(n), () => Response.json({ owner: ME }));
    await show(chosen([], cleared));
    await press(tasks.bulk.take(2));
    expect(cleared).toHaveBeenCalledOnce();
    expect(messages("status")).toEqual([tasks.bulk.done(2)]);
  });

  it("says as a failure how many were not, and why, and keeps those chosen", async () => {
    const kept: string[][] = [];
    answers.set(owner("1"), () => Response.json({ owner: ME }));
    answers.set(owner("2"), refused(403, "not_permitted"));
    await show(chosen(kept, () => undefined));
    await press(tasks.bulk.take(2));
    expect(kept).toHaveLength(1);
    expect(kept[0]).toHaveLength(1);
    expect(messages("alert")).toEqual([tasks.bulk.partly(1, 1, tasks.owner.errors.not_permitted)]);
  });
});

describe("what a move on the dispatch board did", () => {
  type Told = Parameters<typeof NoticeLine>[0]["onTold"];
  type Kept = NonNullable<ReturnType<typeof useOver>[0]["notice"]>;

  function Board({ first, onTold }: { first: Kept; onTold: Told }) {
    const [over, set] = useOver();
    return createElement(
      "div",
      null,
      createElement(
        "button",
        {
          type: "button",
          onClick: () => {
            set.notice(first);
          },
        },
        "Move",
      ),
      over.notice !== null && createElement(NoticeLine, { notice: over.notice, onTold }),
    );
  }
  const after = async (first: Kept, onTold: Told = () => Promise.resolve()) => {
    await show(createElement(Board, { first, onTold }));
    await press("Move");
  };

  it("is a message at the foot, a refusal an alert", async () => {
    await after({ tone: "done", text: "Moved.", call: null });
    expect(messages("status")).toEqual(["Moved."]);
    await after({ tone: "refusal", text: "No room.", call: null });
    expect(messages("alert")).toEqual(["No room."]);
    expect(page.textContent).toBe("Move");
  });

  it("stays over the board where a call is still to make, recorded once by its button", async () => {
    const told = vi.fn<Told>(() => new Promise(() => undefined));
    await after({ tone: "done", text: "Moved. Call Vikram.", call: { moveId: "m1", name: "Vikram" } }, told);
    expect(messages("status")).toEqual([]);
    expect(page.querySelector('[role="alert"]')?.textContent).toBe("Moved. Call Vikram.");
    await press(dispatch.landing.told);
    act(() => {
      page.querySelectorAll("button")[1]?.click();
    });
    expect(told.mock.calls).toEqual([["m1", "Vikram"]]);
  });

  it("stays with no button where the call asks about another day", async () => {
    await after({ tone: "done", text: "Call Vikram to ask about Sat.", call: null, toCall: true });
    expect(page.textContent).toContain("Call Vikram to ask about Sat.");
    expect(button(dispatch.landing.told)).toBeUndefined();
  });
});
