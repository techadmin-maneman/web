// What the console says of an act that went only in part (packages/ui/say.ts), or was pressed with a box empty: a hair
// system's failure taken back but not read again, spend chosen and not taken off, and a claim credited with no amount.
// Every name and figure is made up.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PieceFailure } from "../../apps/ops/src/clients/PieceFailure.tsx";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { spend } from "../../apps/ops/src/content/spend.ts";
import { ClaimSteps } from "../../apps/ops/src/purchasing/ClaimSteps.tsx";
import { SpendScreen } from "../../apps/ops/src/spend/SpendScreen.tsx";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { channelNamed } from "../../src/policy/channels.ts";
import { DISMISS, SAID, tables } from "../../packages/ui/words.ts";
import { fullDate } from "../../packages/web-kit/dates.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const PIECE = {
  ...{ piece_code: "MM-STD-4417-B", base: "Mono", supplier_lot: "L-1109", replaced_at: null },
  ...{ fitted_at: "2026-11-14", replacement_due_at: "2027-06-01" },
  ...{ failed_at: "2027-06-24T06:00:00.000Z", failure_reason: "Shedding" },
};
const ENTRY = {
  ...{ month: "2026-08", spent_date: "2026-08-14", city: "Gurgaon", channel: "partner", campaign: null },
  ...{ amount: 2500000, note: null, source: "manual", link_id: null, cost_line: null },
  ...{ entered_by: "growth@maneman.test", entered_at: "2026-09-01T05:00:00.000Z" },
};
const FLYERS = { ...ENTRY, id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f" };
const POSTERS = { ...ENTRY, id: "6d2e3f4a-5b6c-4d7e-9f8a-0b1c2d3e4f5a", spent_date: "2026-08-15" };
const LIST = {
  ...{ entries: [POSTERS, FLYERS], cities: ["Gurgaon"], channels: ["partner"] },
  ...{ first_day: "2025-09-01", today: "2026-09-21" },
};
const CLAIM = {
  reason: "damaged",
  state: "sent",
  books: "none",
  ...{ id: "cl-1", number: 1, supplier_id: "sup-1", consumable_code: "solvent", name: "Solvent", quantity: 2 },
  ...{ order_number: 3, piece_code: null, unit_price: 250, currency: "USD" },
  ...{ outcome: null, credit_amount: null, note: null, note_sent: null, note_settled: null, note_withdrawn: null },
  ...{ drafted_at: "2026-09-21T06:30:00.000Z", sent_at: "2026-09-21T06:40:00.000Z", decided_at: null },
  ...{ photo_id: null, failed_points: null, books_refused: null },
} as const;

const refusal = () => Response.json({ error: { code: "unavailable", request_id: "r" } }, { status: 503 });

drawMessages();

let page: HTMLDivElement;
let root: Root;
let notes: (string | null)[];
let sent: string[];
/** What each call but the caller's own name is answered. */
let answer: (call: string) => Response | Promise<Response>;

const said = () => document.querySelector("[data-messages]")?.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent.trim()) === name,
  );

async function press(name: string) {
  const found = button(name);
  if (found === undefined) throw new Error(`No button "${name}"`);
  await act(async () => {
    found.click();
    await answered();
  });
}

async function draw(children: ReactNode) {
  act(() => {
    root.render(createElement(PageRefresh, { value: (note: string | null) => void notes.push(note) }, children));
  });
  await act(() => answered());
}

beforeEach(() => {
  openDialogsAsJsdomCan();
  notes = [];
  sent = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (pathname === "/api/whoami") return Promise.resolve(refusal());
      const call = `${init?.method ?? "GET"} ${pathname}`;
      if (!call.startsWith("GET")) sent.push(call);
      return Promise.resolve(answer(call));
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

it("reads the page again where a failure is taken back and the tab is not read, and offers no second Undo", async () => {
  answer = (call) => (call.startsWith("DELETE") ? new Response(null, { status: 204 }) : refusal());
  await draw(createElement(PieceFailure, { clientId: CLIENT, piece: PIECE, reasons: [], onChanged: () => undefined }));
  await press(clients.pieces.failure.undoLabel(PIECE.piece_code));
  expect(sent).toHaveLength(1);
  expect(notes).toEqual([null]);
  expect(said()).toBe(SAID.saved);
});

it("asks before it takes an entry off, by its channel too, and takes it off once however often Yes is pressed", async () => {
  let giveAnswer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    giveAnswer = resolve;
  });
  answer = (call) => (call.startsWith("GET") ? Response.json(LIST) : held.then(() => Response.json({ ok: true })));
  await draw(createElement(SpendScreen));
  const label = spend.removeLabel(fullDate(FLYERS.spent_date), "Gurgaon", "Rs. 25,000");
  await press(label);
  const question = document.querySelector("dialog");
  expect(question?.textContent).toContain(channelNamed(FLYERS.channel));
  await press(DISMISS.cancel);
  expect(document.querySelector("dialog")).toBeNull();
  expect(sent).toEqual([]);

  await press(label);
  const yes = button(spend.remove);
  await act(async () => {
    yes?.click();
    yes?.click();
    await answered();
  });
  expect(sent).toEqual([`POST /api/spend/${FLYERS.id}/remove`]);
  expect(button(label)).toBeDefined();
  await act(async () => {
    giveAnswer();
    await answered();
  });
  expect(button(label)).toBeUndefined();
  expect(document.querySelector("dialog")).toBeNull();
  expect(said()).toContain(SAID.removed);
});

it("says in the question why an entry was not taken off, and keeps it on the list", async () => {
  answer = (call) => (call.startsWith("GET") ? Response.json(LIST) : refusal());
  await draw(createElement(SpendScreen));
  const label = spend.removeLabel(fullDate(FLYERS.spent_date), "Gurgaon", "Rs. 25,000");
  await press(label);
  await press(spend.remove);
  expect(document.querySelector("dialog [role=alert]")?.textContent).not.toBe("");
  expect(button(label)).toBeDefined();
  expect(said()).not.toContain(SAID.removed);
});

it("says why a failure was not taken back, and reads nothing again", async () => {
  answer = refusal;
  await draw(createElement(PieceFailure, { clientId: CLIENT, piece: PIECE, reasons: [], onChanged: () => undefined }));
  await press(clients.pieces.failure.undoLabel(PIECE.piece_code));
  expect(notes).toEqual([]);
  expect(said()).toContain(PIECE.piece_code);
});

it("says how many entries went and how many did not, and never Removed over it", async () => {
  let goes = false;
  answer = (call) => {
    if (call.startsWith("GET")) return Response.json(LIST);
    return goes && call.includes(FLYERS.id) ? Response.json({ ok: true }) : refusal();
  };
  await draw(createElement(SpendScreen));
  await act(async () => {
    page.querySelector<HTMLInputElement>("thead input[type=checkbox]")?.click();
    await answered();
  });
  await press(tables.onChosen(spend.remove, 2));
  await press(spend.remove);
  expect(sent).toHaveLength(2);
  expect(document.body.textContent).toContain(spend.removingSeveral.notDone(2));
  expect(said()).not.toContain(SAID.removed);

  goes = true;
  await press(tables.onChosen(spend.remove, 2));
  await press(spend.remove);
  expect(document.body.textContent).toContain(spend.removingSeveral.done(1));
  expect(document.body.textContent).toContain(spend.removingSeveral.notDone(1));
  expect(said()).not.toContain(SAID.removed);
});

it("marks the credit left empty as Credited is pressed, and sends nothing", async () => {
  answer = refusal;
  await draw(createElement(ClaimSteps, { claim: CLAIM, onDone: () => undefined, onClose: () => undefined }));
  const label = [...document.querySelectorAll("label")].find(
    (each) => each.textContent.trim() === purchasing.claims.credit(CLAIM.currency),
  );
  const box = label?.control as HTMLInputElement;
  const type = (value: string) => {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  type("");
  expect(box.getAttribute("aria-invalid")).not.toBe("true");
  await press(purchasing.claims.credited);
  expect(sent).toEqual([]);
  expect(box.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement === box).toBe(true);
  type("5");
  expect(box.getAttribute("aria-invalid")).not.toBe("true");
});
