// Whoever writes to our number is a lead (docs/decisions/0396-whoever-writes-is-a-lead.md): "Not a client" beside the
// tick, since when they are a lead and what made them one, and the name a booking asks for. Every name and number is
// made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { LINK_SENT, openVisits } from "./book-visit-fixtures.ts";
import { ARJUN, chats, LEAD, threadOf, wrote, type Conversation } from "./fixtures/chats.ts";
import { CLIENT, RECORD } from "./fixtures/clients.ts";
import { signedInLocally } from "./fixtures/whoami.ts";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";

const NOW = new Date("2026-12-14T06:10:00.000Z");
const NUMBER = phoneWords(LEAD.mobile);
const { notAClient, panel, thread } = copy;
const { book } = clients.visits;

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
        not_a_client: held.not_a_client === true,
        address: null,
        credits: null,
        visits: { ...RECORD.visits, upcoming: [], past: [] },
      } satisfies OpsReply<"/api/clients/{id}">)(route),
    "GET /api/quick-replies": json({ replies: [] }),
  });
  await page.goto("/messages");
  await page.getByRole("button", { name: new RegExp(`^${NUMBER.replace("+", "\\+")}`) }).click();
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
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
    expect((right?.x ?? 0) - (left?.x ?? 0) - (left?.width ?? 0)).toBe(12);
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

test("says in the chat why a mark was refused, and offers it no more", async ({ page }) => {
  await openTheirChat(page, { width: 390, height: 844 }, "refused");
  const chat = page.getByRole("region", { name: thread.title(NUMBER) });
  await chat.getByRole("button", { name: notAClient.label }).press("Enter");
  await expect(chat.getByText(notAClient.errors.not_a_client)).toBeVisible();
  await expect(chat.getByRole("button", { name: notAClient.label })).toHaveCount(0);
  await expect(chat.getByRole("heading")).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
});

test("asks the name of someone who has given none before booking them, and books them under it", async ({ page }) => {
  const asked: unknown[] = [];
  await openVisits(page, {
    [`GET /api/clients/${CLIENT.id}`]: json({ ...RECORD, name: "" }),
    "POST /api/visits": (route) => {
      asked.push(route.request().postDataJSON());
      return json(LINK_SENT, 201)(route);
    },
  });
  await page.getByRole("button", { name: book.open }).click();
  const booking = page.getByRole("dialog", { name: book.title(phoneWords(CLIENT.mobile)) });
  const name = booking.getByLabel(book.name, { exact: true });
  await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
  const send = booking.getByRole("button", { name: book.bookAt("Thu 23 Sep", "12 pm") });
  await send.click();
  await expect(booking.getByText(book.errors.name)).toBeVisible();
  await expect(name).toBeFocused();
  expect(await axeViolations(page, (axe) => axe.include("dialog"))).toEqual([]);
  expect(asked).toEqual([]);

  await name.fill("Rohit Malhotra");
  await send.click();
  await expect(page.getByRole("dialog", { name: book.title("Rohit Malhotra") })).toBeVisible();
  expect(asked).toMatchObject([{ client: CLIENT.id, name: "Rohit Malhotra" }]);
});
