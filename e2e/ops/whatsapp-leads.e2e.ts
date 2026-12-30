// Whoever writes to our number is a lead (docs/decisions/0396-whoever-writes-is-a-lead.md): "Not a client" beside the
// tick, since when they are a lead and what made them one, and the name a booking asks for. Every name and number is
// made up.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { LINK_SENT, openVisits } from "./book-visit-fixtures.ts";
import { FIND, FOUND } from "./clients-fixtures.ts";
import { ARJUN, chats, LEAD, threadOf, wrote, type Conversation } from "./fixtures/chats.ts";
import { CLIENT, NEW_RECORD, RECORD } from "./fixtures/clients.ts";
import { TASKS } from "./fixtures/queues.ts";
import { signedInLocally } from "./fixtures/whoami.ts";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { NO_NAME_OR_NUMBER, NO_NUMBER } from "../../apps/ops/src/content/common.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";

const NOW = new Date("2026-12-14T06:10:00.000Z");
const NUMBER = phoneWords(LEAD.mobile);
const { notAClient, panel, thread } = copy;
const { book } = clients.visits;

/** Whether the text is drawn whole on one line. */
const isOnOneLine = (text: Locator) =>
  text.evaluate((node) => {
    const line = Number.parseFloat(getComputedStyle(node).lineHeight);
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect().height < line * 1.5 && node.scrollWidth <= node.clientWidth;
  });

/** How many lines the text is drawn on. */
const linesOf = (text: Locator) =>
  text.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
  });

/** Where a part ends, at its right. */
const endOf = async (part: Locator) => {
  const box = await part.boundingBox();
  return (box?.x ?? 0) + (box?.width ?? 0);
};

/** The chats, the lead's first, with what marking them answers: done, or refused as they have booked since. */
async function openTheirChat(page: Page, size: { width: number; height: number }, marking: "done" | "refused") {
  let held: Conversation = LEAD;
  const others: Conversation = { ...ARJUN, waiting_since: null, reply_by: null };
  await page.clock.install({ time: NOW });
  await page.setViewportSize(size);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon"]),
    "GET /api/conversations": (route) =>
      json(chats(held.not_a_client === true ? [others] : [held, others], { open: 2, mine: 0, waiting: 0 }))(route),
    "GET /api/conversations/{id}": (route) =>
      json(threadOf(held, [wrote(LEAD.last_message_at, "Where are you?")]))(route),
    "POST /api/conversations/{id}/not-a-client": (route) => {
      if (marking === "refused") {
        held = { ...LEAD, not_a_client: null };
        return json({ error: { code: "invalid_request", fields: ["not_a_client"], request_id: "r-1" } }, 400)(route);
      }
      const { not_a_client: marked } = route.request().postDataJSON() as { not_a_client: boolean };
      held = marked
        ? { ...LEAD, not_a_client: true, state: "closed", care_person: null, waiting_since: null, reply_by: null }
        : LEAD;
      return json(threadOf(held, [wrote(LEAD.last_message_at, "Where are you?")]))(route);
    },
    "GET /api/clients/{id}": (route) =>
      json({
        ...RECORD,
        id: LEAD.person?.id ?? "",
        name: "",
        mobile: LEAD.mobile,
        stage: "lead",
        lead: held.not_a_client === true ? null : { since: LEAD.last_message_at, source: "whatsapp" },
        is_lead: held.not_a_client !== true,
        not_a_client: held.not_a_client === true,
        address: null,
        current_patch: NEW_RECORD.current_patch,
        city: NEW_RECORD.city,
        credits: null,
        visits: { ...RECORD.visits, upcoming: [], past: [] },
      } satisfies OpsReply<"/api/clients/{id}">)(route),
    "GET /api/quick-replies": json({ replies: [] }),
    "GET /api/conversations/{id}/report-photos": json({ photos: [] }),
    "GET /api/care-team": json({ team: [], me: "asha@maneman.test" }),
    "GET /api/clients/{id}/usage": json({ measured: false, cohorts: [], actions: [], person_url: null }),
    // Answered too, though nothing here reads them: the API's own answers carry the day's real time (apps' clock.ts).
    "GET /api/message-alerts": json({ rings: true, priority: [], waiting: 0, urgent: false, push_key: null }),
    "GET /api/tasks": json({ ...TASKS, overdue: 0, groups: [] }),
    "GET /api/sos": json({ open: [] }),
  });
  await page.goto("/messages");
  await page.getByRole("button", { name: new RegExp(`^${NUMBER.replace("+", "\\+")}`) }).click();
}

for (const [width, height] of [
  [1440, 900],
  [360, 740],
] as const)
  test(`marks whoever wrote not a client beside the tick, and takes it back, at ${String(width)}`, async ({ page }) => {
    await openTheirChat(page, { width, height }, "done");
    const chat = page.getByRole("region", { name: thread.title(NUMBER) });
    const facts = page.getByRole("complementary", { name: panel.title });
    await expect(facts).toContainText("14 Dec 2026");
    await expect(facts).toContainText(panel.sources.whatsapp);
    const mark = chat.getByRole("button", { name: notAClient.label });
    const tick = chat.getByRole("button", { name: copy.compose.closeChat, exact: true });
    const [left, right] = [await mark.boundingBox(), await tick.boundingBox()];
    expect(right?.y).toBe(left?.y);
    expect((right?.x ?? 0) - (left?.x ?? 0) - (left?.width ?? 0)).toBe(width === 360 ? 8 : 12);
    expect(await isOnOneLine(chat.getByText(copy.views.open))).toBe(true);
    expect(await axeViolations(page)).toEqual([]);

    await mark.click();
    await expect(page.getByText(notAClient.marked)).toBeVisible();
    await expect(mark).toHaveAttribute("aria-pressed", "true");
    await expect(chat.getByRole("heading")).toContainText(notAClient.label);
    expect(await mark.boundingBox()).toEqual(left);
    expect(await axeViolations(page)).toEqual([]);

    await mark.click();
    await expect(page.getByText(notAClient.aLeadAgain)).toBeVisible();
    await expect(mark).toHaveAttribute("aria-pressed", "false");
    await expect(facts).toContainText("14 Dec 2026");
  });

test("says why a mark was refused, and offers it no more", async ({ page }) => {
  await openTheirChat(page, { width: 390, height: 844 }, "refused");
  const chat = page.getByRole("region", { name: thread.title(NUMBER) });
  await chat.getByRole("button", { name: notAClient.label }).press("Enter");
  const said = page.locator("[data-messages]").getByRole("alert");
  await expect(said).toContainText(notAClient.errors.not_a_client);
  await expect(said.getByRole("button")).toHaveCount(0);
  await expect(chat.getByRole("button", { name: notAClient.label })).toHaveCount(0);
  await expect(chat.getByRole("heading")).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
});

for (const [width, height] of [
  [1440, 900],
  [360, 740],
] as const)
  test(`draws a number whole, finding a client who has given no name at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await answer(page, {
      [`GET /api/clients/${CLIENT.id}`]: json({ ...RECORD, name: "" }),
      [FIND]: json({ clients: [{ ...FOUND, name: "", next_visit: null }], more: false }),
    });
    await page.goto(`/clients/${CLIENT.id}/visits`);
    const number = phoneWords(CLIENT.mobile);
    const title = page.getByRole("heading", { level: 1, name: number });
    expect(await isOnOneLine(title)).toBe(true);
    if (width === 360) {
      const beside = await page.getByRole("button", { name: shell.search, exact: true }).boundingBox();
      expect(await endOf(title)).toBeLessThan(beside?.x ?? 0);
    }

    await page.goto("/clients");
    const card = page.getByRole("region", { name: clients.find.recent }).getByRole("link");
    await expect(card).toContainText(clients.stages[RECORD.stage]);
    const name = card.getByText(number);
    expect(await isOnOneLine(name)).toBe(true);
    expect(await endOf(name)).toBeLessThan(await endOf(card));

    await page.getByRole("searchbox", { name: clients.find.label }).fill("98100");
    const found = page.getByRole("region", { name: clients.find.found });
    await expect(found.getByRole("listitem")).toHaveText([
      `${number}${clients.stages[FOUND.stage]} · ${clients.find.noVisit}`,
    ]);
  });

test("says once that someone has neither name nor number now, with no call or chat offered", async ({ page }) => {
  const released = { ...NEW_RECORD, name: "", mobile: `released:${CLIENT.id}` };
  await page.setViewportSize({ width: 360, height: 740 });
  await answer(page, { [`GET /api/clients/${CLIENT.id}`]: json(released) });
  await page.goto(`/clients/${CLIENT.id}/visits`);
  const title = page.getByRole("heading", { level: 1, name: NO_NAME_OR_NUMBER });
  await expect(title).toBeVisible();
  // On two lines at most, short of the search beside it and clear of the actions beneath.
  expect(await linesOf(title.locator("> span"))).toBeLessThanOrEqual(2);
  const beside = await page.getByRole("button", { name: shell.search, exact: true }).boundingBox();
  expect(await endOf(title)).toBeLessThanOrEqual(beside?.x ?? 0);
  const [own, actions] = await Promise.all([
    title.boundingBox(),
    page.getByRole("button", { name: book.open }).first().boundingBox(),
  ]);
  expect((own?.y ?? 0) + (own?.height ?? 0)).toBeLessThanOrEqual(actions?.y ?? 0);
  await expect(page.getByRole("button", { name: book.open }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^(Call|WhatsApp)/ })).toHaveCount(0);
  await expect(page.getByText(NO_NUMBER, { exact: true })).toHaveCount(0);
  await expect(page.getByText("#", { exact: true })).toBeVisible();
});

test("asks the name of someone who has given none before booking them, and books them under it", async ({ page }) => {
  const asked: unknown[] = [];
  await openVisits(page, {
    [`GET /api/clients/${CLIENT.id}`]: json({ ...NEW_RECORD, name: "" }),
    "POST /api/visits": (route) => {
      asked.push(route.request().postDataJSON());
      return json(LINK_SENT, 201)(route);
    },
  });
  await page.getByRole("button", { name: book.open }).first().click();
  const booking = page.getByRole("dialog", { name: book.title(phoneWords(CLIENT.mobile)) });
  const name = booking.getByLabel(book.name, { exact: true });
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  const send = booking.getByRole("button", { name: book.bookAt("Thu 23 Sep", "12:00 pm") });
  await send.click();
  await expect(booking.getByText(book.errors.name)).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport({ ratio: 1 });
  expect(await axeViolations(page, (axe) => axe.include("dialog"))).toEqual([]);
  expect(asked).toEqual([]);

  await name.fill("Rohit Malhotra");
  await send.click();
  await expect(page.getByRole("dialog", { name: book.title("Rohit Malhotra") })).toBeVisible();
  expect(asked).toMatchObject([{ client: CLIENT.id, name: "Rohit Malhotra" }]);
});
