import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, CLIENT, CONSENTS, ERASURE_REQUESTED, fails, json, type Call, type OpsReply } from "./fixtures.ts";
import { NOBODY_LISTED, RECORD_PATH, READ_CONSENTS, NAME, openClient } from "./clients-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { erasure } from "../../apps/ops/src/content/erasure.ts";
import { clientInvite } from "../../apps/ops/src/content/client-invite.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";

const ERASE: Call = `POST ${RECORD_PATH}/erasure`;

type ConsentSource = OpsReply<"/api/clients/{id}/consents">["consents"][number]["source"];

/** What an erasure from the client's page answers: what went. */
const ERASED = {
  erased_at: "2027-09-22T05:12:00.000Z",
  photos_deleted: 1,
  results_deleted: 1,
  visit_photos_deleted: 10,
  messages_cancelled: 0,
  sessions_ended: 1,
  addresses_removed: 1,
} satisfies OpsReply<"/api/clients/{id}/erasure", "post">;

/** Nothing erased: a visit of theirs is still booked. */
const VISIT_BOOKED = {
  error: { code: "visit_booked", request_id: "test" },
  visits: [
    {
      id: "77000000-0000-4000-8000-000000000001",
      type: "service",
      status: "scheduled",
      window_start: "2027-09-27T04:30:00.000Z",
    },
  ],
  bookings: [],
  payments: [],
  links: [],
} satisfies OpsReply<"/api/clients/{id}/erasure", "post", 409>;

test("lists every consent with its state, date and where it was given, and says ops cannot grant one", async ({
  page,
}) => {
  await openClient(page, `/clients/${CLIENT.id}/consents`);
  const row = (purpose: string) => page.getByRole("row").filter({ hasText: purpose });
  await expect(page.getByRole("columnheader", { name: opsCopy.clients.consents.columns.source })).toBeVisible();
  // A visit's own photographs need no consent, so they have no row.
  await expect(row("Photos for the visit record")).toHaveCount(0);
  await expect(row("Photos on referral cards")).toContainText(opsCopy.clients.consents.sources.app_share_sheet);
  await expect(row("Photos in marketing")).toHaveText(/Not given\s*—None\s*—None$/);
  await expect(row("WhatsApp about visits")).toContainText(opsCopy.clients.consents.sources.site_booking);
  await expect(row("WhatsApp about launches")).toContainText(opsCopy.clients.consents.states.withdrawn);
  // Measuring their use of the app, turned off in the app's profile.
  const usage = opsCopy.clients.consents.usage;
  await expect(row(usage.purpose)).toHaveText(
    new RegExp(String.raw`${usage.off}\s*12 Jan 2027\s*${opsCopy.clients.consents.sources.app_profile}$`),
  );
  // Read only: the tab offers no way to change one.
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

// A consent given by booking a visit in the app (ADR 0080) must read apart from the profile's, and one given before
// a consent recorded where must not be given a place (docs/decisions/0094-where-a-consent-was-given.md).
test("names a consent given by booking, and says where a place was not recorded", async ({ page }) => {
  const placeOf: Readonly<Record<string, ConsentSource>> = {
    photos_marketing: "app_booking",
    photos_referral_cards: null,
    whatsapp_visits: "referral_landing",
  };
  // Each given, so each has a place to name.
  const consents = CONSENTS.consents.map((consent) =>
    consent.purpose in placeOf
      ? {
          ...consent,
          state: "given" as const,
          at: consent.at ?? "2026-11-14T08:00:00.000Z",
          source: placeOf[consent.purpose] ?? null,
        }
      : consent,
  );
  await openClient(page, `/clients/${CLIENT.id}/consents`, { [READ_CONSENTS]: json({ ...CONSENTS, consents }) });
  const row = (purpose: string) => page.getByRole("row").filter({ hasText: purpose });
  await expect(row("Photos in marketing")).toContainText(opsCopy.clients.consents.sources.app_booking);
  await expect(row("Photos on referral cards")).toContainText(opsCopy.clients.profile.notRecorded);
  await expect(row("WhatsApp about visits")).toContainText(clientInvite.title);
  expect(await axeViolations(page)).toEqual([]);
});

test("says when the client has asked to be erased, and leaves it to Deletion requests", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/consents`, {
    [READ_CONSENTS]: json(ERASURE_REQUESTED),
  });
  await expect(page.getByText("Deletion requested 18 Sep 2027.")).toBeVisible();
  await expect(page.getByRole("button", { name: `Erase ${CLIENT.name}` })).toHaveCount(0);
});

// The operators' erasure was a script with a shared secret, on the public host, that left no audit entry.
test("erases a client from their page, once ops confirm the request came from their own number", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/consents`, { [ERASE]: json(ERASED) });
  const erasing = page.getByRole("region", { name: erasure.title });
  await erasing.getByRole("button", { name: `Erase ${CLIENT.name}` }).click();

  const confirm = page.getByRole("dialog", { name: `${erasure.confirm(CLIENT.name)}?` });
  await expect(confirm.getByRole("button", { name: DISMISS.cancel })).toBeFocused();
  await expect(confirm).toContainText("Invoices in Books, for 8 years, by law");
  const now = confirm.getByRole("button", { name: erasure.confirm(CLIENT.name) });
  await confirm.getByRole("checkbox", { name: erasure.checked }).check();
  // The number is blanked by erasing, so the chat on the phone is deleted first: the press marks it, and sends nothing.
  await now.click();
  await expect(confirm.getByRole("checkbox", { name: erasure.chatDeleted })).toBeFocused();
  await confirm.getByRole("checkbox", { name: erasure.chatDeleted }).check();

  const sent = page.waitForRequest((request) => request.url().endsWith("/erasure") && request.method() === "POST");
  await now.click();
  expect((await sent).postDataJSON()).toEqual({});
  await expect(page.getByRole("region", { name: erasure.done.title })).toBeFocused();
  await expect(page.getByRole("heading", NAME)).toHaveCount(0);
  await expect(page.getByRole("link", { name: erasure.done.back })).toBeVisible();
});

// The question is taller than a short phone: what it was refused came beneath its own buttons.
test("shows the whole of a refused erasure above its buttons, on a short phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openClient(page, `/clients/${CLIENT.id}/consents`, { [ERASE]: fails(503, "unavailable") });
  await page
    .getByRole("region", { name: erasure.title })
    .getByRole("button", { name: `Erase ${CLIENT.name}` })
    .click();
  const asked = page.getByRole("dialog");
  await asked.getByRole("checkbox", { name: erasure.checked }).check();
  await asked.getByRole("checkbox", { name: erasure.chatDeleted }).check();
  await asked.getByRole("button", { name: erasure.confirm(CLIENT.name) }).click();
  await expect(asked.getByRole("alert")).toBeVisible();
  const clear = () =>
    asked.evaluate((dialog) => {
      const foot = dialog.querySelector("[data-panel-foot]")?.getBoundingClientRect().top ?? 0;
      return Math.round(foot - (dialog.querySelector("[role=alert]")?.getBoundingClientRect().bottom ?? Infinity));
    });
  await expect.poll(clear).toBeGreaterThanOrEqual(8);
});

// Kept by the page as it opened, they were let go only by the page once erased, which had closed by then.
test("offers a client no more whose erasure is answered after their page is left", async ({ page }) => {
  const erased = Promise.withResolvers<undefined>();
  await openClient(page, `/clients/${CLIENT.id}/consents`, {
    "GET /api/clients": json(NOBODY_LISTED),
    [ERASE]: async (route) => {
      await erased.promise;
      return json(ERASED)(route);
    },
  });
  const erasing = page.getByRole("region", { name: erasure.title });
  const asked = page.getByRole("dialog");
  await erasing.getByRole("button", { name: `Erase ${CLIENT.name}` }).click();
  await asked.getByRole("checkbox", { name: erasure.checked }).check();
  await asked.getByRole("checkbox", { name: erasure.chatDeleted }).check();
  await asked.getByRole("button", { name: erasure.confirm(CLIENT.name) }).click();
  // The question holds the page until it is answered, so the page is left from beneath it, as by the browser's own Back.
  await page
    .getByRole("navigation", { includeHidden: true })
    .getByRole("link", { name: opsCopy.shell.nav.clients, exact: true, includeHidden: true })
    .first()
    .dispatchEvent("click");
  const recent = page.getByRole("region", { name: opsCopy.clients.find.recent });
  await expect(recent.getByRole("link", { name: new RegExp(CLIENT.name) })).toBeVisible();

  const answered = page.waitForResponse((response) => response.url().endsWith("/erasure"));
  erased.resolve(undefined);
  await answered;
  await page.reload();
  // The list beneath is drawn after the clients opened lately would be.
  await expect(page.getByText(opsCopy.clients.list.noneYet)).toBeVisible();
  await expect(recent).toHaveCount(0);
});

test("erases anyway when a visit is booked, once ops say to cancel it and refund them", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/consents`, { [ERASE]: json(VISIT_BOOKED, 409) });
  const erasing = page.getByRole("region", { name: erasure.title });
  const asked = page.getByRole("dialog");
  await erasing.getByRole("button", { name: `Erase ${CLIENT.name}` }).click();
  await asked.getByRole("checkbox", { name: erasure.checked }).check();
  await asked.getByRole("checkbox", { name: erasure.chatDeleted }).check();
  await asked.getByRole("button", { name: erasure.confirm(CLIENT.name) }).click();

  await expect(asked).toContainText(erasure.owed.visit_booked);
  await answer(page, { [ERASE]: json(ERASED) });
  const anyway = asked.getByRole("button", { name: erasure.anyway });
  await anyway.click();
  await expect(asked.getByRole("checkbox", { name: erasure.settle.visit_booked })).toBeFocused();
  await asked.getByRole("checkbox", { name: erasure.settle.visit_booked }).check();

  const sent = page.waitForRequest((request) => request.url().endsWith("/erasure") && request.method() === "POST");
  await anyway.click();
  expect((await sent).postDataJSON()).toEqual({ override_open_bookings: true });
  await expect(page.getByRole("region", { name: erasure.done.title })).toBeFocused();
});

/** Opens the step from the page and makes both ticks. */
async function ready(page: Page) {
  const opener = page
    .getByRole("region", { name: erasure.title })
    .getByRole("button", { name: `Erase ${CLIENT.name}` });
  const asked = page.getByRole("dialog");
  await opener.click();
  await asked.getByRole("checkbox", { name: erasure.checked }).check();
  await asked.getByRole("checkbox", { name: erasure.chatDeleted }).check();
  return { opener, asked, send: asked.getByRole("button", { name: erasure.confirm(CLIENT.name) }) };
}

test("opens the erasure in the drawer, and Escape gives the keyboard back to its button", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/consents`);
  const { opener, asked } = await ready(page);
  await page.keyboard.press("Escape");
  await expect(asked).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("goes back from what is owed to the first step, its ticks as they were", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/consents`, { [ERASE]: json(VISIT_BOOKED, 409) });
  const { opener, asked, send } = await ready(page);
  await send.click();
  await expect(asked.getByRole("alert")).toContainText(erasure.owed.visit_booked);
  await expect(asked.getByRole("button", { name: DISMISS.cancel })).toBeFocused();
  await asked.getByRole("button", { name: DISMISS.back }).click();
  await expect(asked.getByRole("checkbox", { name: erasure.checked })).toBeChecked();
  await expect(asked.getByRole("checkbox", { name: erasure.chatDeleted })).toBeChecked();
  await expect(send).toBeFocused();
  // Asked again, the server says again what is owed; the cross leaves both.
  await send.click();
  await expect(asked.getByRole("alert")).toBeVisible();
  await asked.getByRole("button", { name: CLOSE }).click();
  await expect(asked).toHaveCount(0);
  await expect(opener).toBeFocused();
});

// Erasing anyway cancels visits and refunds bookings before it erases, so one that broke may have done part of it.
test("never says an erasure failed that may have been made, and reads the page again once left", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/consents`, { [ERASE]: json(VISIT_BOOKED, 409) });
  const { asked, send } = await ready(page);
  await send.click();
  await asked.getByRole("checkbox", { name: erasure.settle.visit_booked }).check();
  await answer(page, { [ERASE]: fails(500, "internal_error") });
  await asked.getByRole("button", { name: erasure.anyway }).click();
  await expect(asked.getByRole("alert").filter({ hasText: erasure.errors.unconfirmed })).toBeVisible();
  await expect(asked).not.toContainText(erasure.errors.unknown);

  const reread = page.waitForRequest((request) => request.url().endsWith(RECORD_PATH) && request.method() === "GET");
  await asked.getByRole("button", { name: CLOSE }).click();
  await reread;
  await expect(page.getByRole("heading", NAME)).toBeVisible();
});
