// A payment link sent again from its task (apps/ops/src/tasks/PaymentLinkActions.tsx): asked first, with its sum; an
// answer that nothing went is said in the question, which stays, and an address not copied stands in the row.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../../apps/ops/src/api.ts";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { askLink } from "../../apps/ops/src/content/common.ts";
import { PaymentLinkActions } from "../../apps/ops/src/tasks/PaymentLinkActions.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const copy = tasks.link;
const SUBJECT = "Manoj Iyer";
const URL_SENT = "https://rzp.io/i/example";
const TASK = {
  id: "96000000-0000-4000-8000-000000000072",
  person: null,
  facts: { group: "payment_owed", state: "sent", amount: 200000, url: URL_SENT },
  detail: null,
  since: "2027-09-16T07:30:00.000Z",
  due: null,
  owner: null,
} as unknown as Task;

drawMessages();
openDialogsAsJsdomCan();
const QUESTION = askLink("Rs. 2,000");

let page: HTMLDivElement;
let root: Root;
let outcome: string;
let sent: number;

const message = (role: string) => document.querySelector(`[data-messages] [role=${role}]`);
const question = () => document.querySelector("dialog");
const answer = async (words: string) => {
  await act(async () => {
    [...(question()?.querySelectorAll("button") ?? [])].find((each) => each.textContent === words)?.click();
    await answered();
  });
};
const press = async (label: string) => {
  await act(async () => {
    page.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`)?.click();
    await answered();
  });
};

beforeEach(() => {
  sent = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => {
      if (url.endsWith("/resend")) sent += 1;
      return Promise.resolve(
        // Who is signed in is not known, so every action is shown.
        new URL(url, "https://ops.maneman.test").pathname === "/api/whoami"
          ? Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 })
          : Response.json({ outcome }),
      );
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(PaymentLinkActions, { task: TASK, subject: SUBJECT }));
  });
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
  vi.unstubAllGlobals();
});

describe("a payment link sent again", () => {
  it("sends nothing until it is answered, nor on No", async () => {
    outcome = "resent";
    await press(copy.resend);
    expect(question()?.textContent).toContain(QUESTION.title);
    await answer(DISMISS.cancel);
    expect([question(), sent]).toEqual([null, 0]);
  });

  it("is said as done once it went", async () => {
    outcome = "resent";
    await press(copy.resend);
    await answer(QUESTION.yes);
    expect([question(), sent]).toEqual([null, 1]);
    expect(message("status")?.textContent).toContain(copy.outcomes.resent);
  });

  it.each(["refused", "not_texted"] as const)("is said in the question, which stays, when %s", async (each) => {
    outcome = each;
    await press(copy.resend);
    await answer(QUESTION.yes);
    expect(question()?.textContent).toContain(copy.outcomes[each]);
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
