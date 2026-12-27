// The app in Hindi (docs/prompts/tech-redesign.md, "Hindi and language switching"): one tap from the sign-in, or Me's
// Language row, and every screen is drawn again in it without a reload, a refusal already showing among them; the
// phone keeps the choice, past a sign-out too; and a visit part way through keeps its place.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { LOCAL_LOGIN_CODE } from "../../scripts/lib/local-stack.ts";
import { JOB_ID, todayInIndia } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { startedThrough, stepAction } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const HINDI = techCopy.languageNames.hi;
const ENGLISH = techCopy.languageNames.en;

/** Moves within the app as a tap does (packages/ui/router.tsx), so the page is never loaded again. */
async function goInApp(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

/** A mark on the page itself: a reload would take it away. */
const marked = (page: Page) =>
  page.evaluate(() => {
    document.body.dataset.sameLoad = "yes";
  });

/** The lines whose words run past the box that cuts them off. */
function cutOff(lines: readonly Element[]): readonly (string | null)[] {
  return lines
    .filter((line) => {
      const words = document.createRange();
      words.selectNodeContents(line);
      let box = line.parentElement;
      while (box !== null && getComputedStyle(box).overflowX === "visible") box = box.parentElement;
      return box !== null && words.getBoundingClientRect().right > box.getBoundingClientRect().right + 0.5;
    })
    .map((line) => line.textContent);
}

test("the sign-in switches to Hindi in one tap, and the phone keeps the choice", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();

  await page.getByRole("button", { name: HINDI }).click();
  await expect(page.getByRole("heading", { level: 1, name: "साइन इन" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "मोबाइल नंबर" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await expect(page.getByRole("button", { name: ENGLISH })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "साइन इन" })).toBeVisible();

  await page.getByRole("button", { name: ENGLISH }).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("a refusal already on the sign-in is said again in the language chosen", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  fake.codeClosed = true;
  await page.goto("/");
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);
  await expect(page.getByRole("alert")).toHaveText(techCopy.signIn.errors.code_expired);

  await page.getByRole("button", { name: HINDI }).click();
  await expect(page.getByRole("alert")).toHaveText("यह कोड अब नहीं चलेगा।");
});

test("the language chosen outlasts a sign-out, which wipes the phone", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto("/me");
  await page.getByRole("button", { name: new RegExp(`^${techCopy.me.language}`) }).click();
  await page.getByRole("dialog").getByRole("radio", { name: HINDI }).click();
  await expect(page.getByRole("heading", { level: 1, name: "प्रोफ़ाइल" })).toBeVisible();

  await page.getByRole("button", { name: "साइन आउट", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "साइन आउट", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "साइन इन" })).toBeVisible();

  // Opened again, signed out as the server has it, the app reads the phone's choice before it draws.
  fake.signedIn = false;
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "साइन इन" })).toBeVisible();
});

// With its text at 130% the sheet put its choices below a 390 x 844 screen, where no tap reached them.
test("Me's Language sheet keeps both languages on the screen with its text at 130%", async ({ page }) => {
  await fakeTech(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/me");
  // The app's policy refuses a style tag; the property set from script is drawn as zoom draws larger text.
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "1.3");
  });
  await page.getByRole("button", { name: new RegExp(`^${techCopy.me.language}`) }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("radio", { name: ENGLISH })).toBeInViewport();
  await expect(sheet.getByRole("radio", { name: HINDI })).toBeInViewport();
  await sheet.getByRole("radio", { name: HINDI }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
});

// Hindi's line is longer than English's, and lost its end on the narrowest phone.
test("Schedule's drives are said whole in Hindi at 360 px, with the text at 130%", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/me");
  await page.getByRole("button", { name: new RegExp(`^${techCopy.me.language}`) }).click();
  await page.getByRole("dialog").getByRole("radio", { name: HINDI }).click();
  // The first visit ending as the drive starts, then long before it: the drive alone in its place, and beside free time.
  for (const [minutes, zoom] of [
    [90, 1],
    [90, 1.3],
    [110, 1.3],
  ] as const) {
    fake.firstMinutes = minutes;
    await page.goto(`/week/${todayInIndia()}`);
    await page.evaluate((scale) => {
      document.documentElement.style.setProperty("zoom", String(scale));
    }, zoom);
    const drives = page.getByText(/मिनट · .+ तक निकलें$/);
    await expect(drives.first()).toBeVisible();
    expect(await drives.evaluateAll(cutOff)).toEqual([]);
  }
});

test("Me's Language row switches every screen without a reload, and a visit keeps its place", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.checklist })).toBeVisible();
  await marked(page);
  // One task a screen: on to the second.
  await stepAction(page).click();
  await expect(page.getByText(techCopy.visit.task(2, 3), { exact: true })).toBeVisible();

  await goInApp(page, "/me");
  await page.getByRole("button", { name: new RegExp(`^${techCopy.me.language}`) }).click();
  // The choice closes the sheet as it is made.
  await page.getByRole("dialog").getByRole("radio", { name: HINDI }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "प्रोफ़ाइल" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^भाषा/ })).toContainText(HINDI);
  expect(await axeViolations(page)).toEqual([]);

  // Back to the visit within the app: on the task it was on, in Hindi, the page never loaded again.
  await goInApp(page, `/jobs/${JOB_ID}/checklist`);
  await expect(page.getByRole("heading", { level: 1, name: "सर्विस" })).toBeVisible();
  await expect(page.getByText("काम 2/3", { exact: true })).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-same-load", "yes");
});

test("the close-out says what was decided in Hindi around ops' own reason, which stays as they wrote it", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.lostReasons = [{ id: "moved_away", label: "Client moved to another city" }];
  startedThrough(fake, "before_photos", "checklist", "consumables", "profile");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: /^Mane Man Essential/ }).click();
  await stepAction(page).click();
  await page.getByRole("radio", { name: techCopy.steps.outcome.notNow, exact: true }).click();
  await page.getByRole("button", { name: "Client moved to another city" }).click();
  // What they wear is asked of someone not going ahead (docs/decisions/0407-the-patch-they-wear.md).
  await page.getByRole("radio", { name: techCopy.steps.currentPatch.no, exact: true }).check();
  await stepAction(page).click();
  await expect(page.getByText(techCopy.closeOut.notNow("client moved to another city"))).toBeVisible();
  const closeOut = new URL(page.url()).pathname;

  await goInApp(page, "/me");
  await page.getByRole("button", { name: new RegExp(`^${techCopy.me.language}`) }).click();
  await page.getByRole("dialog").getByRole("radio", { name: HINDI }).click();
  await goInApp(page, closeOut);
  await expect(page.getByText("अभी नहीं · Client moved to another city", { exact: true })).toBeVisible();
});

const HAIR = "Mane Man Essential · 8 × 10 in · #1B · 20% grey · 120% density";

/** A phone that kept Hindi, as the app reads it before it first draws. */
const keptHindi = (page: Page) =>
  page.addInitScript(() => {
    window.localStorage.setItem("mm-tech-language", "hi");
  });

test("Kit says its names and amounts in Hindi where the catalog holds them, and a product's name whole", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.kit = {
    held: [
      {
        code: "solvent",
        name: "Solvent",
        unit: "ml",
        sku: "bottle",
        sku_size: 100,
        quantity: 120,
        low: false,
        ops_told: false,
        usable: 120,
        hair_system: false,
        lots: [{ lot_code: "SV-2", expires_on: "2031-01-31", quantity: 120, use_first: false, recalled: false }],
        units: [],
      },
      {
        code: "tape_strips",
        name: "Tape strips",
        unit: "strip",
        sku: "strip",
        sku_size: 1,
        quantity: 5,
        low: false,
        ops_told: false,
        usable: 5,
        hair_system: false,
        lots: [{ lot_code: "TS-1", expires_on: "2031-03-31", quantity: 5, use_first: false, recalled: false }],
        units: [],
      },
    ],
    coming: [
      {
        id: "tr-1",
        code: "hs_exact",
        name: HAIR,
        unit: "piece",
        sku: "piece",
        sku_size: 1,
        quantity: 2,
        from: "Gurgaon stockroom",
        sent_at: "2030-07-01T05:00:00.000Z",
        units: ["MM-ESS-0000007-H", "MM-ESS-0000008-J"],
      },
    ],
    returned: [],
    forecast: [
      {
        code: "shampoo",
        name: "Shampoo sachet",
        unit: "sachet",
        sku: "sachet",
        sku_size: 1,
        need: 6,
        have: 0,
        coming: 0,
      },
    ],
    visits: 3,
    pieces: [],
    asked: null,
    deliveries: [],
    tools: [],
    check_by: null,
    items: [],
  };
  await keptHindi(page);
  await page.goto("/kit");

  await expect(page.getByText("सॉल्वेंट", { exact: true })).toBeVisible();
  await expect(page.getByText("टेप स्ट्रिप", { exact: true })).toBeVisible();
  // A lot by its code and expiry, as the prototype writes it, its count bare at the row's end.
  await expect(page.locator("main")).toContainText("TS-1 · 31 मार्च 2031 तक");
  // The product and its count on one line, its details beneath, as ops named them.
  await expect(page.locator("main")).toContainText("Mane Man Essential · 2 पीस");
  await expect(page.locator("main")).toContainText("8 × 10 in · #1B · 20% grey · 120% density");
  await expect(page.getByRole("rowheader", { name: "शैम्पू पाउच" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("strips");
});

test("the client's history says a consumable the catalog holds in Hindi", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.history = {
    alerts: [],
    visits: [
      {
        id: "b0000000-0000-4000-8000-000000000042",
        date: "2026-09-01",
        type: "service",
        technician: "Imran",
        yours: true,
        result: "done",
        note: null,
        photos: [],
        consumables: [
          { name: "Tape strips", quantity: 2, unit: "strip" },
          { name: "Solvent", quantity: 10, unit: "ml" },
          { name: "Walker tape", quantity: 3, unit: null },
        ],
        piece: null,
      },
    ],
  };
  await keptHindi(page);
  await page.goto(`/jobs/${JOB_ID}/history`);
  await expect(page.locator("main")).toContainText("2 टेप स्ट्रिप · 10 ml सॉल्वेंट · Walker tape × 3");
  await expect(page.locator("main")).toContainText("आप · हो गया");
});

// The line that says all is uploaded ran off the right of Profile and Kit; Today's wrapped.
test("the line at the head of Profile and Kit is whole in Hindi at 320 px, with the text at 130%", async ({ page }) => {
  await fakeTech(page);
  await keptHindi(page);
  await page.setViewportSize({ width: 320, height: 760 });
  for (const path of ["/me", "/kit"]) {
    await page.goto(path);
    const line = page.locator("header").getByRole("status");
    await expect(line).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "130%";
    });
    const ends = await line.evaluate((said) =>
      Math.max(...[...said.children].map((part) => part.getBoundingClientRect().right)),
    );
    expect(ends, path).toBeLessThanOrEqual(320);
  }
});
