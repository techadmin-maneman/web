// Growth · Words (docs/decisions/0126-the-words-page.md), which no board draws. A row opens the line's record, where
// its wording changes where it reads (docs/decisions/0212-editing-in-place.md). Every name is made up.

import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, changedBy, json, type OpsReply } from "./answer.ts";
import { CLOSE, EDITING, review } from "../../apps/ops/src/content/common.ts";
import { words as copy } from "../../apps/ops/src/content/words.ts";
import { givesAway, hairSystems } from "../../site/src/content/hair-systems.ts";

type Word = OpsReply<"/api/words">["words"][number];

/** The one message changed here; every other is in its flow. */
const REPLY: Word = {
  key: "message:care_after_hours_v1",
  surface: "message",
  group: "Messages",
  where: "care_after_hours_v1",
  text: "Thank you for your message.\nWe're back at {{1}} and will reply by {{2}}.",
  reviewed: true,
  now: "Thank you for your message.\nWe're back at {{1}} and will reply by {{2}}.",
  changed: null,
  longest: 108,
  on_site: null,
};
const HERO: Word = {
  key: "site:home/hero.title",
  surface: "site",
  group: "Home",
  where: "hero",
  text: "A hair patch, fitted at home.",
  reviewed: false,
  now: "Hair, fitted at home.",
  changed: { by: "growth@maneman.test", at: "2026-10-05T06:30:00.000Z" },
  longest: 50,
  on_site: false,
};
const FAQ: Word = {
  ...HERO,
  key: "site:home/faq.title",
  where: "faq",
  text: "Questions",
  now: "Questions",
  changed: null,
  longest: 29,
  on_site: true,
};

async function open(page: Page, extra: Parameters<typeof answer>[1] = {}) {
  await answer(page, {
    "GET /api/words": json({ words: [REPLY, HERO, FAQ], published: null }),
    "GET /api/words/history": json({ versions: [] }),
    ...extra,
  });
  await page.goto("/words");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const row = (page: Page, place: string) =>
  page.getByRole("row").filter({ has: page.getByRole("button", { name: copy.open(place), exact: true }) });

async function recordOf(page: Page, place: string) {
  await page.getByRole("button", { name: copy.open(place), exact: true }).click();
  return page.getByRole("dialog", { name: place });
}

test("lists every line with the wording in force, who changed it, and whether the site has it", async ({ page }) => {
  await open(page);
  await expect(row(page, "Top of the page, title").getByRole("cell").nth(1)).toHaveText(
    `Hair, fitted at home.Changed by growth@maneman.test, Mon 5 Oct${copy.notOnSite}`,
  );
  await expect(row(page, "Top of the page, title").getByRole("cell").nth(2)).toHaveText(copy.review.notReviewed);
  // As the redesign says it: how many lines wait for a publish, above the table and on the head's button; never
  // published, the line that waits says it all.
  await expect(page.getByText(copy.publish.waiting(1), { exact: true })).toBeVisible();
  await expect(page.getByText(copy.publish.never, { exact: true })).toHaveCount(0);
  await expect(row(page, "Care after hours")).toBeVisible();
});

test("changes the after-hours reply where its wording reads, keeping its details", async ({ page }) => {
  let sent: unknown = null;
  await open(page, {
    "POST /api/words": (route: Route) => {
      sent = route.request().postDataJSON();
      const now = (sent as { text: string }).text;
      return json({
        word: { ...REPLY, now, changed: { by: "growth@maneman.test", at: "2026-10-11T06:30:00.000Z" } },
      })(route);
    },
  });
  const record = await recordOf(page, "Care after hours");
  await expect(record.getByText(copy.form.keep("{{1}}, {{2}}"), { exact: false })).toBeVisible();
  await expect(record.getByText(copy.form.atOnce, { exact: true })).toBeVisible();
  await record.getByRole("button", { name: `${EDITING.change} ${copy.form.wording}` }).click();
  const reworded = "Thank you for writing.\nWe're back at {{1}} and will reply by {{2}}.";
  await record.getByRole("textbox", { name: copy.form.wording }).fill(reworded);
  await record.getByRole("button", { name: EDITING.save }).click();
  await expect(record.getByRole("status")).toHaveText(EDITING.saved);
  expect(sent).toEqual({ key: REPLY.key, text: reworded });
  await expect(row(page, "Care after hours")).toContainText("Thank you for writing.");
});

// A line was kept as last worded here, so a colleague's wording of it since was not shown.
test("shows a line as next read, after it was changed here", async ({ page }) => {
  const worded = (now: string) => ({
    ...FAQ,
    now,
    changed: { by: "growth@maneman.test", at: "2026-10-11T06:30:00.000Z" },
  });
  const list = (faq: Word) => ({ words: [REPLY, HERO, faq], published: null });
  const lines = changedBy(list(FAQ), list(worded("Ask us anything")), json({ word: worded("Your questions") }));
  await open(page, { "GET /api/words": lines.read, "POST /api/words": lines.write });
  const record = await recordOf(page, "Questions, title");
  await record.getByRole("button", { name: `${EDITING.change} ${copy.form.wording}` }).click();
  await record.getByRole("textbox", { name: copy.form.wording }).fill("Your questions");
  await record.getByRole("button", { name: EDITING.save }).click();
  await expect(record.getByRole("status")).toHaveText(EDITING.saved);
  await record.getByRole("button", { name: CLOSE }).click();
  await expect(row(page, "Questions, title")).toContainText("Ask us anything");
});

test("says why words are refused", async ({ page }) => {
  await open(page, {
    "POST /api/words": json(
      { error: { code: "invalid_request", fields: ["text.first_line"], request_id: "r-1" } },
      400,
    ),
  });
  const record = await recordOf(page, "Care after hours");
  await record.getByRole("button", { name: `${EDITING.change} ${copy.form.wording}` }).click();
  await record.getByLabel(copy.form.wording).fill("About your fitting.\nWe're back at {{1}} and will reply by {{2}}.");
  await record.getByRole("button", { name: EDITING.save }).click();
  await expect(record.getByRole("alert")).toHaveText(copy.errors.first_line);
});

test("puts a line back to the code’s wording from its history, read in its box before it is kept", async ({ page }) => {
  let sent: unknown = null;
  await open(page, {
    "GET /api/words/history": json({
      versions: [
        {
          id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
          text: HERO.now,
          set_by: "growth@maneman.test",
          set_at: "2026-10-05T06:30:00.000Z",
        },
      ],
    }),
    "POST /api/words": (route: Route) => {
      sent = route.request().postDataJSON();
      return json({ word: { ...HERO, now: HERO.text, changed: null } })(route);
    },
  });
  const record = await recordOf(page, "Top of the page, title");
  await record.getByRole("button", { name: copy.form.toCode }).click();
  const box = record.getByRole("textbox", { name: copy.form.wording });
  await expect(box).toHaveValue(HERO.text);
  await expect(box).toBeFocused();
  expect(sent).toBeNull();
  await record.getByRole("button", { name: EDITING.save }).click();
  await expect.poll(() => sent).toEqual({ key: HERO.key, text: null });
});

// Rows read "Bar at the foot · Whatsapp label", with no way to see the line where it sits, and "Last published … by a
// service token".
test("names each line in plain words, and opens the page it sits on", async ({ page }) => {
  const sticky: Word = {
    ...FAQ,
    key: "site:home/stickyBar.whatsappLabel",
    where: "stickyBar",
    text: "Message us on WhatsApp",
    now: "Message us on WhatsApp",
  };
  await open(page, {
    "GET /api/words": json({
      words: [sticky, REPLY],
      published: { at: "2026-10-11T06:30:00.000Z", by: "5ef59a45.access", lines: 1 },
    }),
  });
  await expect(page.getByText(/^Last published .+, automatically\.$/)).toBeVisible();
  const record = await recordOf(page, "Bar at the foot, WhatsApp button");
  await expect(record.getByRole("link", { name: copy.seePage })).toHaveAttribute("href", /^https?:\/\/[^/]+\/$/);
  await record.getByRole("button", { name: CLOSE }).click();
  await expect((await recordOf(page, "Care after hours")).getByRole("link", { name: copy.seePage })).toHaveCount(0);
});

// The four share their words, so a line says whose it is and opens the page that shows it: that one's own, or the
// range's (site/src/content/hair-systems.ts).
test("names each hair system's lines by it, and opens the page that shows each", async ({ page }) => {
  const line = (key: string, text: string) => ({
    ...FAQ,
    key,
    group: "Hair patches",
    where: "hairSystems",
    text,
    now: text,
  });
  const lines = hairSystems.flatMap((system, index) => [
    line(`site:hairSystems/hairSystems.${String(index)}.parts.1.title`, system.parts[1]?.title ?? ""),
    line(`site:hairSystems/hairSystems.${String(index)}.pick`, system.pick),
    line(`site:hairSystems/hairSystems.${String(index)}.short.knots`, system.short.knots),
  ]);
  // A row of what gives a poor one away that the range's page leaves out, and one it has.
  lines.push(
    line("site:hairSystems/givesAway.edge.label", givesAway.edge.label),
    line("site:hairSystems/givesAway.fit.label", givesAway.fit.label),
  );
  await open(page, { "GET /api/words": json({ words: lines, published: null }) });
  const shownOn = [
    ...hairSystems.flatMap(({ name, slug }) => [
      [`${name}, parts 2, title`, `/hair-patches/${slug}`],
      [`${name}, pick`, "/hair-patches"],
      [`${name}, short, knots`, "/hair-patches"],
    ]),
    ["Gives away, edge", "/hair-patches/essential"],
    ["Gives away, fit", "/hair-patches"],
  ] as const;
  for (const [place = "", path = ""] of shownOn) {
    const record = await recordOf(page, place);
    await expect(record.getByRole("link", { name: copy.seePage })).toHaveAttribute("href", new RegExp(`${path}$`));
    await record.getByRole("button", { name: CLOSE }).click();
  }
});

test("publishes the site’s changed words once confirmed", async ({ page }) => {
  let published = false;
  await open(page, {
    "POST /api/words/publish": (route: Route) => {
      published = true;
      return json({ published: { at: "2026-10-11T06:30:00.000Z", by: "growth@maneman.test", lines: 1 } })(route);
    },
  });
  await page.getByRole("button", { name: copy.publish.openCount(1) }).click();
  await expect(page.getByText(copy.publish.changed(1))).toBeVisible();
  expect(published).toBe(false);
  await page.getByRole("button", { name: review.send, exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(copy.publish.done);
  expect(published).toBe(true);
});
