// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md): Home's line, their page, and the
// answers sent. What is asked of whom, and what is kept, are test/worker/app/hair-questions.test.ts's; Home is answered
// here with the questions a booking has left to ask.

import type { Page } from "@playwright/test";
import { expect, expectNoPointerOn, expectNothingPersonalSent, recordedOnward, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { dayBoxHolds, WINDOWS } from "../calendars.ts";
import { indiaDate } from "../../packages/web-kit/dates.ts";
import { passedThrough } from "./booking-fixtures.ts";
import { signIn } from "./signed-in.ts";
import { holds, named, signedIn, SIZES } from "./text-sizes.ts";
import * as appCopy from "../../apps/app/src/content.ts";

const copy = appCopy.questions;

interface Asked {
  readonly stage: boolean;
  readonly remedies: boolean;
  readonly skin: boolean;
  /** Of another brand's hair patch, before our first service of it. */
  readonly hair_patch?: {
    readonly brand: boolean;
    readonly fitted_month: boolean;
    readonly last_service_date: boolean;
  };
}

/** Home as the local API answers it, with the questions `asked` says; what is sent is kept, and nothing is asked after. */
async function asking(page: Page, asked: Asked): Promise<unknown[]> {
  const sent: unknown[] = [];
  await passedThrough(page, "**/api/me", (me: Record<string, unknown>) =>
    "first_name" in me ? { ...me, questions: sent.length === 0 ? { hair_patch: null, ...asked } : null } : me,
  );
  await page.route("**/api/me/hair-questions", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  return sent;
}

const stage = (page: Page, name: string | RegExp) =>
  page.getByRole("radiogroup", { name: copy.stage }).getByRole("radio", { name });
const remedy = (page: Page, name: string) =>
  page.getByRole("group", { name: copy.remedies }).getByRole("button", { name, exact: true });
const send = (page: Page) => page.getByRole("button", { name: copy.send });
/** That they were sent, said over the Home it opens. */
const thanked = async (page: Page) => {
  await expect(page.getByRole("status").filter({ hasText: copy.sent[0] })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
};
const row = (page: Page) => page.getByRole("link", { name: copy.row });

// A request still passing through when a test ends is let go, rather than failing the test it outlived.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("Home asks, and the answers are sent once there is one to each", async ({ page, usage }) => {
  const sent = await asking(page, { stage: true, remedies: true, skin: true });
  await signIn(page);
  await row(page).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.questions })).toBeVisible();
  // Pressed with neither answered, each question says its own line, and the first takes the keyboard.
  await send(page).click();
  const lines = appCopy.missing.questions;
  await expect(page.locator("[data-missed]")).toHaveText([lines.stage, lines.remedies]);
  expect(await axeViolations(page)).toEqual([]);

  await stage(page, /Stage\sIV/).check();
  await expect(page.locator("[data-missed]")).toHaveText([lines.remedies]);
  await remedy(page, copy.remedyNames.minoxidil).click();
  await remedy(page, copy.remedyNames.none).click();
  await expect(remedy(page, copy.remedyNames.minoxidil)).toHaveAttribute("aria-pressed", "false");
  await remedy(page, copy.remedyNames.transplant).click();
  await remedy(page, copy.remedyNames.other_systems).click();
  await expect(remedy(page, copy.remedyNames.none)).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("textbox", { name: copy.skin }).fill("  Allergic to latex  ");
  for (const size of SIZES) await holds(page, size, "the questions, answered");

  // Nothing pressed or typed is in a recording: the page is one blank box there.
  await recordedOnward(page, usage);
  expectNothingPersonalSent(usage, ["latex", "pressed", /tagName\W+textarea/]);
  await expectNoPointerOn(page, usage, remedy(page, copy.remedyNames.transplant));

  await send(page).click();
  await thanked(page);
  expect(await axeViolations(page)).toEqual([]);
  expect(sent).toEqual([
    { norwood_stage: "IV", remedies: ["transplant", "other_systems"], skin_and_allergies: "Allergic to latex" },
  ]);
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
  await expect(row(page)).toHaveCount(0);
});

test.describe("a stage still missing, with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("shows the line above the stages, pressed from the end of the page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await asking(page, { stage: true, remedies: true, skin: true });
    await signIn(page);
    await row(page).click();
    await remedy(page, copy.remedyNames.none).click();
    await page.getByRole("textbox", { name: copy.skin }).fill("None");
    await send(page).click();
    await expect(page.locator("[data-missed]")).toHaveText([appCopy.missing.questions.stage]);
    await expect(page.locator("[data-missed]")).toBeInViewport({ ratio: 0.9 });
  });
});

test("Home asks beneath each kind of card, one rule between the row and what follows it", async ({ page }) => {
  const [today, tomorrow] = [0, 1].map((days) => indiaDate(new Date(Date.now() + days * 86_400_000).toISOString()));
  const firstFit = { type: "first_fit", date: tomorrow, length_minutes: 180 };
  const CARDS = {
    consultation: { type: "consultation", date: tomorrow, length_minutes: 60 },
    "first fit": firstFit,
    "demo and fit": { ...firstFit, one_visit: { covered: false, code: null } },
    "visit's day": { ...firstFit, date: today },
  };
  let visit: object = CARDS.consultation;
  await passedThrough(page, "**/api/me", (me: { next_visit?: object | null }) =>
    me.next_visit === undefined || me.next_visit === null
      ? me
      : {
          ...me,
          state: "lead",
          prompt: null,
          next_visit: { ...me.next_visit, ...visit },
          questions: { stage: true, remedies: true, skin: true, hair_patch: null },
        },
  );
  // Made to order and arrived, which Home says beneath until the first fit is done.
  await page.route("**/api/me/custom-orders", (route) =>
    route.fulfill({
      json: {
        orders: [
          {
            number: 12,
            status: "arrived",
            promised_on: null,
            refundable_after: null,
            amount: 4_500_000,
            pay_url: null,
          },
        ],
      },
    }),
  );
  await signedIn(page);
  for (const [card, each] of Object.entries(CARDS)) {
    visit = each;
    await page.goto("/");
    await expect(row(page), card).toBeVisible();
    await expect(page.getByText(appCopy.home.customOrder.arrived)).toBeVisible();
    const rule = await row(page).evaluate((link) => {
      const next = link.closest("ul")?.nextElementSibling;
      if (next === null || next === undefined) return "none";
      const { borderTopWidth, borderTopColor } = getComputedStyle(next);
      // A card on grey keeps an edge of no colour, which forced colours draw.
      return borderTopColor === "rgba(0, 0, 0, 0)" ? "0px" : borderTopWidth;
    });
    expect(rule, `the rule above what follows the row, beneath the ${card}`).toBe("0px");
    for (const size of SIZES) await holds(page, size, `${card} at ${named(size)}`);
  }
});

test("only what we do not have is asked, and not being sure is an answer", async ({ page }) => {
  const sent = await asking(page, { stage: true, remedies: false, skin: false });
  await signIn(page);
  await row(page).click();
  await expect(page.getByRole("group", { name: copy.remedies })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await stage(page, copy.notSure).check();
  await send(page).click();
  await thanked(page);
  expect(sent).toEqual([{ norwood_stage: null, remedies: [], skin_and_allergies: null }]);
});

const patchBox = (page: Page, name: string) =>
  page.getByRole("region", { name: copy.hairPatch.title }).getByLabel(name, { exact: true });

test("before a service of their own hair patch, it is asked of too, above the rest", async ({ page, usage }) => {
  const hair_patch = { brand: true, fitted_month: true, last_service_date: true };
  const sent = await asking(page, { stage: false, remedies: true, skin: true, hair_patch });
  await signIn(page);
  await row(page).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([copy.hairPatch.title, copy.remedies]);
  for (const size of SIZES) await holds(page, size, "the hair patch, empty");
  await patchBox(page, copy.hairPatch.brand).fill("  Northfield ");
  await patchBox(page, copy.hairPatch.fitted).fill("2026-07");
  await patchBox(page, copy.hairPatch.lastService).fill("2026-08-20");
  await remedy(page, copy.remedyNames.none).click();
  expect(await axeViolations(page)).toEqual([]);
  await recordedOnward(page, usage);
  expectNothingPersonalSent(usage, ["Northfield"]);
  await send(page).click();
  await thanked(page);
  expect(sent).toEqual([
    {
      norwood_stage: null,
      remedies: ["none"],
      skin_and_allergies: null,
      hair_patch: { brand: "Northfield", fitted_month: "2026-07", last_service_date: "2026-08-20" },
    },
  ]);
});

test("with the hair patch alone left to ask, what is not known may be left empty", async ({ page }) => {
  const hair_patch = { brand: false, fitted_month: true, last_service_date: true };
  const sent = await asking(page, { stage: false, remedies: false, skin: false, hair_patch });
  await signIn(page);
  await row(page).click();
  await expect(patchBox(page, copy.hairPatch.brand)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([copy.hairPatch.title]);
  // A day still to come is not sent as one not known: Send goes to its box, until it is emptied.
  const serviced = patchBox(page, copy.hairPatch.lastService);
  await serviced.fill("2099-01-01");
  await send(page).click();
  await expect(serviced).toBeFocused();
  await expect(serviced).toHaveAttribute("aria-invalid", "true");
  expect(sent).toEqual([]);
  await serviced.fill("");
  await send(page).click();
  await thanked(page);
  expect(sent).toMatchObject([{ hair_patch: { brand: null, fitted_month: null, last_service_date: null } }]);
});

for (const [sized, windows] of Object.entries(WINDOWS))
  test(`the month and the day asked of it hold, and the sheet of each, ${sized}`, async ({ page }) => {
    const hair_patch = { brand: false, fitted_month: true, last_service_date: true };
    await asking(page, { stage: false, remedies: false, skin: false, hair_patch });
    await signIn(page);
    await row(page).click();
    const { fitted, lastService } = copy.hairPatch;
    await dayBoxHolds(page, windows, fitted, patchBox(page, fitted), "2021-05");
    await dayBoxHolds(page, windows, lastService, patchBox(page, lastService), "2021-05-26");
  });

test("the reminder in the inbox asks them, and opens them", async ({ page }) => {
  await asking(page, { stage: true, remedies: true, skin: true });
  const alert = { id: "a1", kind: "hair_questions", visit_id: "v1", update: null, at: new Date().toISOString() };
  await page.route("**/api/me/alerts", (route) =>
    route.fulfill({ json: { alerts: [{ ...alert, read: false }], push_key: null } }),
  );
  await page.route("**/api/me/alerts/read", (route) => route.fulfill({ status: 204 }));
  await signIn(page);
  await page.goto("/alerts");
  const words = appCopy.ALERTS.hair_questions;
  const reminder = page.getByRole("link", { name: words?.title });
  await expect(reminder).toContainText(words?.line ?? "no words");
  for (const size of SIZES) await holds(page, size, "the inbox, its reminder asking");
  expect(await axeViolations(page)).toEqual([]);
  await reminder.click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.questions })).toBeVisible();
});

test("answers that did not send are kept, to send again", async ({ page }) => {
  const sent = await asking(page, { stage: false, remedies: true, skin: true });
  await signIn(page);
  await row(page).click();
  await remedy(page, copy.remedyNames.none).click();
  await page.getByRole("textbox", { name: copy.skin }).fill("Dry scalp");
  await page.route("**/api/me/hair-questions", (route) => route.abort(), { times: 1 });
  await send(page).click();
  await expect(page.getByRole("alert")).toHaveText(copy.failed);
  await expect(page.getByRole("alert")).toBeInViewport();
  await send(page).click();
  await thanked(page);
  expect(sent).toEqual([{ norwood_stage: null, remedies: ["none"], skin_and_allergies: "Dry scalp" }]);
});

test("a second tap while the answers are sending sends nothing more", async ({ page }) => {
  const sent = await asking(page, { stage: false, remedies: true, skin: false });
  const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
  await page.route("**/api/me/hair-questions", async (route) => {
    await held;
    return route.fallback();
  });
  await signIn(page);
  await row(page).click();
  await remedy(page, copy.remedyNames.none).click();
  await send(page).click();
  const sending = page.getByRole("button", { name: copy.sending });
  await expect(sending).toHaveAttribute("aria-busy", "true");
  await sending.click({ force: true });
  release(undefined);
  await thanked(page);
  expect(sent).toHaveLength(1);
});

// Three to a row with the text enlarged broke "Stage III" in two.
test("a stage's name keeps to one line, whatever the width and the size of the text", async ({ page }) => {
  await asking(page, { stage: true, remedies: false, skin: false });
  await signIn(page);
  await row(page).click();
  await expect(stage(page, copy.notSure)).toBeVisible();
  for (const size of [...SIZES, { width: 320, zoom: 1 }, { width: 390, zoom: 1.3 }]) {
    await page.setViewportSize({ width: size.width, height: 844 });
    const cards = page.locator("label").filter({ hasText: /^Stage\s[IV]+/ });
    const lines = await cards.evaluateAll((labels, zoom) => {
      document.documentElement.style.setProperty("zoom", String(zoom));
      return labels.map((label) => {
        // The name is the card's own words, before the line that says what the stage is.
        const name = document.createTreeWalker(label, NodeFilter.SHOW_TEXT).nextNode() ?? label;
        const words = document.createRange();
        words.selectNodeContents(name);
        return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
      });
    }, size.zoom);
    expect(lines, `the stages at ${named(size)}`).toEqual([1, 1, 1, 1, 1]);
  }
});

test("with nothing to ask, their page is Home", async ({ page }) => {
  await signIn(page);
  await page.goto("/questions");
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(row(page)).toHaveCount(0);
});
