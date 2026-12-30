// Deletion requests: the accounts clients have asked us to erase, decided here
// (docs/decisions/0049-dpdp.md). The API is answered from e2e/ops/fixtures.ts,
// since only a client's own app makes a request, and nothing in these tests
// erases anybody. The clock is fixed to the day the fixture's dates are read
// against, so the days left of the 30 mean the same thing on every run.
//
// An erasure cannot be undone, so what is checked here is mostly that it is
// hard to do by accident: two steps, the consequences written out, and the
// confirmation sending nothing until ops say they have checked the request.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  decidedBy,
  DELETION_REQUESTS,
  fails,
  json,
  TASKS_READ_ON,
  type Call,
  type OpsReply,
} from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import * as decisionsCopy from "../../apps/ops/src/content/decisions.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { DISMISS, states } from "../../packages/ui/words.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { expectNoPanel } from "./panel-leaving.ts";

/** Someone who may read the deletion requests but not decide them: every call but the decision. */
const READ_ONLY = json({
  signed_in_as: "care@localhost",
  sign_out: null,
  staff: {
    enforced: true,
    listed: true,
    roles: rolesOf([{ department: "operations", level: "view", geography: "national", place: null }]),
    may_call: Object.keys(ROUTE_NEEDS).filter((call) => call !== "POST /api/deletion-requests/{id}/decision"),
  },
  cities: ["Gurgaon"],
  every_city: true,
} satisfies OpsReply<"/api/whoami">);

const FIRST = DELETION_REQUESTS.requests[0];
const DECISION = `/api/deletion-requests/${FIRST?.id ?? ""}/decision` as const;
const DECIDE: Call = `POST ${DECISION}`;
const DELETE = decisionsCopy.deletions.queue.deleteLabel("Rohit Malhotra");
const ERASE = decisionsCopy.deletions.queue.confirm("Rohit Malhotra");

/** The API's refusal while the client still has a visit booked, naming it (src/routes/ops/profile.ts). */
const VISIT_BOOKED = {
  error: { code: "visit_booked", request_id: "test" },
  visits: [
    {
      id: "33000000-0000-4000-8000-000000000002",
      type: "service",
      status: "scheduled",
      window_start: "2027-09-25T03:30:00.000Z",
    },
  ],
  bookings: [],
  payments: [],
  links: [],
} satisfies OpsReply<"/api/deletion-requests/{id}/decision", "post", 409>;
const CHECKED = decisionsCopy.deletions.queue.checked;
const CHAT_DELETED = decisionsCopy.deletions.queue.chatDeleted;

async function open(page: Page, decision = json({ state: "done" })): Promise<void> {
  await page.clock.setFixedTime(TASKS_READ_ON);
  const left = { ...DELETION_REQUESTS, requests: DELETION_REQUESTS.requests.slice(1) };
  const { read, write } = decidedBy(DELETION_REQUESTS, left, decision);
  await answer(page, { "GET /api/deletion-requests": read, [DECIDE]: write });
  await page.goto("/deletion-requests");
  await expect(page.getByRole("heading", { level: 1, name: decisionsCopy.deletions.title })).toBeVisible();
}

const words = decisionsCopy.deletions.queue;
// The list's panel is titled as its page, its heading read rather than shown again.
const queue = (page: Page) => page.getByRole("region", { name: decisionsCopy.deletions.title });
const row = (page: Page, name: string) => queue(page).getByRole("row").filter({ hasText: name });
const drawer = (page: Page, name = "Rohit Malhotra") => page.getByRole("dialog", { name });
/** The step an erasure is asked in, over the request in its drawer. */
const question = (page: Page) => drawer(page).locator("[data-drawer-part]:not([hidden])");

/** Opens a request from the client's name, in a drawer by their name. */
async function opened(page: Page, name: string) {
  await queue(page)
    .getByRole("button", { name: words.openLabel(name) })
    .click();
  return drawer(page, name);
}

/** Opens the confirmation on the first request from its row, as far as anything goes without the check. */
async function ask(page: Page): Promise<void> {
  await row(page, "Rohit Malhotra").getByRole("button", { name: DELETE }).click();
  await expect(question(page).getByRole("heading", { name: `${ERASE}?` })).toBeVisible();
}

test("lists every request a row: when asked, the days left of the 30, what to settle; how many beside the title", async ({
  page,
}) => {
  await open(page);
  await expect(queue(page).getByRole("rowheader")).toHaveCount(3);
  await expect(row(page, "Rohit Malhotra")).toContainText("5 days left");
  await expect(row(page, "Ashish Gill")).toContainText("5 days overdue");
  await expect(row(page, "Karan Bose")).toContainText(opsCopy.waiting.today);
  await expect(row(page, "Ashish Gill")).toContainText(words.settle.visit_booked);
  await expect(row(page, "Karan Bose")).toContainText(words.settle.none);
  await expect(page.getByRole("main").getByText(words.toDecide(3), { exact: true })).toBeVisible();

  await expect(await opened(page, "Rohit Malhotra")).toContainText("+91 98100 04417 · requested Sat 28 Aug");
});

test("says when a client booked a visit after asking, so ops ask before erasing", async ({ page }) => {
  await open(page);
  await expect(await opened(page, "Ashish Gill")).toContainText(words.bookedSince("24 Sep 2027"));
});

test("says what must be settled before a client can be erased, with the way to their tab", async ({ page }) => {
  await open(page);
  const ashish = await opened(page, "Ashish Gill");
  await expect(ashish).toContainText(words.errors.visit_booked);
  await expect(ashish.getByRole("link", { name: words.settleOn.visits })).toBeVisible();
});

test("offers no one-tap erase: the row's Erase only opens the confirmation", async ({ page }) => {
  await open(page);
  let sent = 0;
  page.on("request", (request) => {
    if (request.url().includes("/decision")) sent += 1;
  });
  await ask(page);
  expect(sent).toBe(0);
});

test("says what an erasure destroys and what it keeps, before it can be sent", async ({ page }) => {
  await open(page);
  await ask(page);
  const confirm = question(page);
  await expect(confirm).toContainText(words.warning);
  await expect(confirm.getByRole("heading", { name: words.deleted.title })).toBeVisible();
  for (const item of words.deleted.items) await expect(confirm).toContainText(item);
  await expect(confirm.getByRole("heading", { name: words.kept.title })).toBeVisible();
  await expect(confirm).toContainText("Invoices in Books, for 8 years, by law");
});

test("opens on Cancel, so a stray press erases nobody", async ({ page }) => {
  await open(page);
  await ask(page);
  await expect(drawer(page).getByRole("button", { name: DISMISS.cancel })).toBeFocused();
});

test("erases nobody until ops say they have checked the request, and marks what they have not", async ({ page }) => {
  await open(page);
  let sent = 0;
  page.on("request", (request) => {
    if (request.url().includes("/decision")) sent += 1;
  });
  await ask(page);
  const send = drawer(page).getByRole("button", { name: ERASE });
  const checked = drawer(page).getByRole("checkbox", { name: CHECKED });
  // The number is blanked by the erasure, so the chat on the phone goes first.
  const chatDeleted = drawer(page).getByRole("checkbox", { name: CHAT_DELETED });
  await send.click();
  await expect(checked).toBeFocused();
  for (const box of [checked, chatDeleted]) await expect(box).toHaveAttribute("aria-invalid", "true");
  await checked.check();
  await send.click();
  await expect(chatDeleted).toBeFocused();
  await expect(checked).not.toHaveAttribute("aria-invalid");
  await expect(chatDeleted).toHaveAttribute("aria-invalid", "true");
  expect(sent).toBe(0);
});

/** Ticks both checks and sends the erasure. */
async function erase(page: Page): Promise<void> {
  await drawer(page).getByRole("checkbox", { name: CHECKED }).check();
  await drawer(page).getByRole("checkbox", { name: CHAT_DELETED }).check();
  await drawer(page).getByRole("button", { name: ERASE }).click();
}

test("erases the client once it is confirmed, and the request leaves the list", async ({ page }) => {
  await open(page);
  await ask(page);
  const sent = page.waitForRequest((request) => request.url().endsWith(DECISION) && request.method() === "POST");
  await erase(page);
  // The route wants the field either way, and an erasure carries no reason.
  expect((await sent).postDataJSON()).toEqual({ decision: "delete", reason: null });
  await expect(row(page, "Rohit Malhotra")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: words.done.delete })).toBeVisible();
});

test("keeps the account when the confirmation is called off", async ({ page }) => {
  await open(page);
  await ask(page);
  await drawer(page).getByRole("button", { name: DISMISS.cancel }).click();
  // The keyboard goes to the drawer's Erase, where the confirmation stood, not to the top of the drawer.
  await expect(drawer(page).getByRole("button", { name: DELETE })).toBeFocused();
});

test("says in the step what argues against erasing, and Back shows the request again", async ({ page }) => {
  await open(page);
  await row(page, "Ashish Gill")
    .getByRole("button", { name: words.deleteLabel("Ashish Gill") })
    .click();
  const step = drawer(page, "Ashish Gill").locator("[data-drawer-part]:not([hidden])");
  await expect(step.getByRole("heading", { level: 2 })).toHaveText(`${words.confirm("Ashish Gill")}?`);
  await expect(step).toContainText(words.bookedSince("24 Sep 2027"));
  await expect(step.getByRole("link", { name: words.settleOn.visits })).toBeVisible();
  await step.getByRole("button", { name: DISMISS.back }).click();
  await expect(step.getByRole("heading", { level: 2 })).toHaveText("Ashish Gill");
  await expect(step.getByRole("button", { name: words.deleteLabel("Ashish Gill") })).toBeFocused();
});

test("closes the request with the step by Escape, the keyboard on the row’s Erase", async ({ page }) => {
  await open(page);
  await ask(page);
  await page.keyboard.press("Escape");
  await expectNoPanel(page);
  await expect(row(page, "Rohit Malhotra").getByRole("button", { name: DELETE })).toBeFocused();
});

test("never says an erasure failed that may have been made, and reads the list again once left", async ({ page }) => {
  await open(page, fails(500, "internal_error"));
  await ask(page);
  await erase(page);
  await expect(drawer(page).getByRole("alert")).toContainText(words.errors.unconfirmed);
  const reread = page.waitForRequest(
    (request) => request.url().endsWith("/api/deletion-requests") && request.method() === "GET",
  );
  await page.keyboard.press("Escape");
  await reread;
});

test("moves the keyboard to the list’s heading once a request is decided", async ({ page }) => {
  await open(page);
  await ask(page);
  await erase(page);
  await expect(page.getByRole("heading", { level: 2, name: decisionsCopy.deletions.title })).toBeFocused();
});

// The Tasks board links an erasure request to its row here.
test("opens the request a task named", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/deletion-requests": json(DELETION_REQUESTS) });
  await page.goto(`/deletion-requests#request-${FIRST?.id ?? ""}`);
  await expect(drawer(page)).toBeVisible();
});

test("keeps the account with a reason, which it will not send without", async ({ page }) => {
  await open(page, json({ state: "rejected" }));
  await row(page, "Rohit Malhotra")
    .getByRole("button", { name: words.rejectLabel("Rohit Malhotra") })
    .click();
  const reason = drawer(page).getByRole("textbox", { name: words.reason.label });
  await expect(reason).toBeFocused();
  const send = drawer(page).getByRole("button", { name: words.reason.confirm });
  // Sent with none, the decision asked for below would be this press's, with no reason in it.
  await send.click();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveAttribute("aria-invalid", "true");

  await reason.fill("The number’s owner says they did not ask.");
  const sent = page.waitForRequest((request) => request.url().endsWith(DECISION) && request.method() === "POST");
  await send.click();
  expect((await sent).postDataJSON()).toEqual({
    decision: "reject",
    reason: "The number’s owner says they did not ask.",
  });
  await expect(row(page, "Rohit Malhotra")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: words.done.reject })).toBeVisible();
});

// Ops were told to reload; the page now reads itself again in place and says why.
test("says so when someone has decided it already, reads the list again, and the client is not erased", async ({
  page,
}) => {
  await open(page, fails(404, "not_found"));
  await ask(page);
  const reread = page.waitForRequest(
    (request) => request.url().endsWith("/api/deletion-requests") && request.method() === "GET",
  );
  await erase(page);
  await reread;
  await expectNoPanel(page);
  await expect(page.getByText(words.errors.not_found)).toBeVisible();
  await expect(row(page, "Rohit Malhotra")).toBeVisible();
});

test("says what to settle first when the client still has a visit booked, and erases nothing", async ({ page }) => {
  await open(page, json(VISIT_BOOKED, 409));
  await ask(page);
  await erase(page);
  const refusal = drawer(page).getByRole("alert");
  await expect(refusal).toContainText(words.errors.visit_booked);
  await expect(refusal.getByRole("link", { name: words.settleOn.visits })).toHaveAttribute(
    "href",
    `/clients/${FIRST?.person_id ?? ""}/visits`,
  );
  await expect(row(page, "Rohit Malhotra")).toBeVisible();
});

test("says so when nothing is waiting, and nothing beside the title", async ({ page }) => {
  await answer(page, { "GET /api/deletion-requests": json({ requests: [] }) });
  await page.goto("/deletion-requests");
  await expect(page.getByText(words.empty)).toBeVisible();
  await expect(page.getByRole("main").getByText(words.toDecide(0), { exact: true })).toHaveCount(0);
});

test("offers no Erase or Keep to someone who may only read the requests", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/deletion-requests": json(DELETION_REQUESTS), "GET /api/whoami": READ_ONLY });
  await page.goto("/deletion-requests");
  await expect(row(page, "Rohit Malhotra")).toBeVisible();
  await expect(queue(page).getByRole("button", { name: DELETE })).toHaveCount(0);
  await expect(queue(page).getByRole("button", { name: words.rejectLabel("Rohit Malhotra") })).toHaveCount(0);
  const rohit = await opened(page, "Rohit Malhotra");
  await expect(rohit.getByRole("button", { name: DELETE })).toHaveCount(0);
});

test("holds the list's room while it is read", async ({ page }) => {
  await answer(page, {
    "GET /api/deletion-requests": async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      return json(DELETION_REQUESTS)(route);
    },
  });
  await page.goto("/deletion-requests");
  await expect(page.getByRole("main").getByText(states.loading)).toBeVisible();
  await expect(page.getByText("Rohit Malhotra")).toBeVisible();
});

test("says so when the list cannot be loaded, and loads it on Try again", async ({ page }) => {
  await answer(page, { "GET /api/deletion-requests": fails(503, "unavailable") });
  await page.goto("/deletion-requests");
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);

  await answer(page, { "GET /api/deletion-requests": json(DELETION_REQUESTS) });
  await page.getByRole("button", { name: opsCopy.states.retry }).click();
  await expect(page.getByText("Rohit Malhotra")).toBeVisible();
});

test("meets WCAG 2.2 AA with the list, and with the confirmation open", async ({ page }) => {
  await open(page);
  expect(await axeViolations(page)).toEqual([]);

  await ask(page);
  expect(await axeViolations(page)).toEqual([]);
});
