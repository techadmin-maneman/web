// A payment link sent again from its task (apps/ops/src/tasks/PaymentLinkActions.tsx): an answer that nothing went is
// said as a failure, with no second go that would change nothing, and an address not copied stands in the row.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../../apps/ops/src/api.ts";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { PaymentLinkActions } from "../../apps/ops/src/tasks/PaymentLinkActions.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const copy = tasks.link;
const SUBJECT = "Manoj Iyer";
const URL_SENT = "https://rzp.io/i/example";
const TASK = {
  id: "96000000-0000-4000-8000-000000000072",
  person: null,
  facts: { group: "payment_owed", state: "sent", url: URL_SENT },
  detail: null,
  since: "2027-09-16T07:30:00.000Z",
  due: null,
  owner: null,
} as unknown as Task;

drawMessages();

let page: HTMLDivElement;
let root: Root;
let outcome: string;

const message = (role: string) => document.querySelector(`[data-messages] [role=${role}]`);
const press = async (label: string) => {
  await act(async () => {
    page.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`)?.click();
    await answered();
  });
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) =>
      Promise.resolve(
        // Who is signed in is not known, so every action is shown.
        new URL(url, "https://ops.maneman.test").pathname === "/api/whoami"
          ? Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 })
          : Response.json({ outcome }),
      ),
    ),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(PaymentLinkActions, { task: TASK, subject: SUBJECT }));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

describe("a payment link sent again", () => {
  it("is said as done once it went", async () => {
    outcome = "resent";
    await press(copy.resend);
    expect(message("status")?.textContent).toContain(copy.outcomes.resent);
  });

  it.each(["refused", "not_texted"] as const)("is said as a failure, with nothing to press, when %s", async (each) => {
    outcome = each;
    await press(copy.resend);
    expect(message("alert")?.textContent).toContain(copy.outcomes[each]);
    expect(message("alert")?.querySelector("button") === null).toBe(true);
  });

  it("shows the address in the row where the browser would not copy it", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("no")) } });
    await press(copy.copy);
    const line = [...page.children].find((each) => each.textContent.includes(URL_SENT));
    expect(line?.className).toMatch(/byHand/);
    expect(line?.textContent).toContain(clients.visits.book.inTheWay.notCopiedHere(URL_SENT));
    expect(line?.querySelector("button") === null).toBe(true);
  });
});
