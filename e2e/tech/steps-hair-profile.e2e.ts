// Board B's in-job steps under a gloved hand: one tap is one write, a label is
// checked before it can strand the close-out, the piece step takes what the
// pieces tab needs, and every step says where the technician is.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { ANSWERS, JOB_ID, ROHITS_PROFILE, type HairProfile } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { deviceRecordOnPhone } from "./on-phone.ts";
import { startedThrough, writesTo, brassMarks } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { stepAction } from "./steps-fixtures.ts";

// The client's hair profile, which no board draws: the fit spec, then the history, sent as one write, on no consent
// of its own (docs/decisions/0106-a-clients-hair-profile.md).
test.describe("the client’s hair profile", () => {
  async function atTheProfile(page: Page, profile: HairProfile | null = null): Promise<Fake> {
    const fake = await fakeTech(page);
    fake.type = "consultation";
    fake.profile = profile;
    startedThrough(fake, "before_photos", "checklist", "consumables");
    await page.goto(`/jobs/${JOB_ID}/profile`);
    await expect(page.getByRole("heading", { level: 1, name: techCopy.steps.titles.profile })).toBeVisible();
    return fake;
  }

  const next = (page: Page) => stepAction(page);

  test("takes the fit spec, then the history, and sends them as one", async ({ page }) => {
    const fake = await atTheProfile(page);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true }).click();
    // A size reads length by width, so the length is asked first.
    const { base_length_in: length, base_width_in: width } = techCopy.profile.measurements;
    const base = page.getByRole("region", { name: techCopy.profile.sections.base });
    await expect(base.getByRole("textbox").first()).toHaveAccessibleName(length);
    await page.getByRole("textbox", { name: length }).fill("10");
    await page.getByRole("textbox", { name: width }).fill("8");
    // Measured, then matched: the colour and style are a page of their own.
    await next(page).click();
    await expect(page.getByRole("heading", { level: 1, name: techCopy.profile.match.title })).toBeVisible();
    // The suppliers' order, not #1 … #8 then #1B.
    await expect(
      page.getByRole("radiogroup", { name: techCopy.profile.sections.colour, exact: true }).getByRole("radio"),
    ).toHaveText([
      techCopy.profile.colours["1"],
      techCopy.profile.colours["1B"],
      techCopy.profile.colours["2"],
      techCopy.profile.colours["3"],
      techCopy.profile.colours["4"],
      techCopy.profile.colours["5"],
      techCopy.profile.colours["6"],
      techCopy.profile.colours["7"],
      techCopy.profile.colours["8"],
    ]);
    await page.getByRole("radio", { name: techCopy.profile.colours["1B"] }).click();
    // The grey opens at none: what is typed takes its place, and left blank it is none again.
    const grey = page.getByRole("textbox", { name: techCopy.profile.sections.grey });
    await expect(grey).toHaveValue("0");
    await grey.click();
    await page.keyboard.type("20");
    await expect(grey).toHaveValue("20");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect(grey).toHaveValue("");
    await grey.press("Tab");
    await expect(grey).toHaveValue("0");
    await page.getByRole("radio", { name: techCopy.profile.densities["120"] }).click();
    await page.getByRole("radio", { name: "Mane Man Natural" }).click();
    await page.getByRole("radio", { name: techCopy.profile.attachments.tape, exact: true }).click();
    expect(await brassMarks(page)).toBe(1);
    await next(page).click();

    await expect(page.getByRole("heading", { level: 1, name: techCopy.profile.history.title })).toBeVisible();
    await page.getByRole("button", { name: techCopy.profile.remedies.minoxidil }).click();
    await page.getByRole("button", { name: techCopy.profile.remedies.transplant }).click();
    await page.getByRole("textbox", { name: techCopy.profile.history.year }).fill("2019");
    await page.getByRole("textbox", { name: techCopy.profile.history.skin }).fill("Dry at the crown");
    expect(await axeViolations(page)).toEqual([]);
    await next(page).click();

    // A consultation takes no after photographs, so the outcome follows, opening on its Options.
    await expect(page.getByRole("heading", { level: 1, name: techCopy.options.title })).toBeVisible();
    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    expect(writesTo(fake, "profile")[0]?.body).toEqual({
      fit: {
        norwood_stage: "IV",
        base_width_in: 8,
        base_length_in: 10,
        colour: "1B",
        grey_percent: 0,
        density_percent: 120,
        product: "natural",
        attachment: "tape",
      },
      history: { remedies: ["minoxidil", "transplant"], transplant_year: 2019, skin_and_allergies: "Dry at the crown" },
      // No version stood before this one.
      based_on: null,
    });
  });

  test("keeps what was typed when the app closes part-way, and lets it go once sent", async ({ page }) => {
    const fake = await atTheProfile(page);
    await page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true }).click();
    await page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in }).fill("8");
    await page.getByRole("textbox", { name: techCopy.profile.measurements.base_length_in }).fill("10");
    // Each part names the part after it.
    await expect(next(page)).toHaveText(techCopy.visit.next(techCopy.profile.match.title));
    await next(page).click();
    await page.getByRole("radio", { name: "Mane Man Natural" }).click();
    await page.getByRole("radio", { name: techCopy.profile.attachments.tape, exact: true }).click();
    await expect(next(page)).toHaveText(techCopy.visit.next(techCopy.profile.history.title));
    await next(page).click();
    await page.getByRole("textbox", { name: techCopy.profile.history.skin }).fill("Dry at the crown");
    // The draft is written as it is typed; a slow phone may still be writing the last of it.
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).toContain("Dry at the crown");

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: techCopy.profile.history.title })).toBeVisible();
    await expect(page.getByRole("textbox", { name: techCopy.profile.history.skin })).toHaveValue("Dry at the crown");
    await page.getByRole("button", { name: techCopy.steps.back }).click();
    await expect(page.getByRole("radio", { name: "Mane Man Natural" })).toBeChecked();
    await page.getByRole("button", { name: techCopy.steps.back }).click();
    await expect(page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in })).toHaveValue("8");
    await expect(page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true })).toBeChecked();

    await next(page).click();
    await next(page).click();
    await next(page).click();
    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    await page.goto(`/jobs/${JOB_ID}/profile`);
    await expect(page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in })).toHaveValue("");
  });

  test("keeps Next dim until the Norwood stage is chosen", async ({ page }) => {
    await atTheProfile(page);
    await expect(page.getByText(techCopy.profile.chooseStage, { exact: true })).toBeVisible();
    await expect(stepAction(page)).toBeDisabled();
    await page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true }).click();
    await expect(next(page)).toBeEnabled();
  });

  // A chosen chip under the mouse went blank: its words took the paper of its fill.
  test("keeps a chosen choice's words readable under the pointer", async ({ page }) => {
    await atTheProfile(page);
    const stage = page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true });
    await stage.click();
    await stage.hover();
    const look = await stage.evaluate((chip) => {
      const style = getComputedStyle(chip);
      return { words: style.color, fill: style.backgroundColor };
    });
    expect(look.words).not.toBe(look.fill);
  });

  test("says which way the base's width and length run, and reads it with each", async ({ page }) => {
    await atTheProfile(page);
    await expect(page.getByText(techCopy.profile.sections.baseHow)).toBeVisible();
    for (const key of ["base_width_in", "base_length_in"] as const) {
      const box = page.getByRole("textbox", { name: techCopy.profile.measurements[key] });
      await expect(box).toHaveAccessibleDescription(techCopy.profile.sections.baseHow);
    }
  });

  test("keeps Next dim on a figure out of its range, and says the range", async ({ page }) => {
    await atTheProfile(page);
    await page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true }).click();
    const width = page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in });
    // A figure says no range until it is out of it.
    // Inches, as the section's title says: "2–12 in".
    const range = techCopy.profile.range(2, 12);
    await expect(page.getByText(range)).toHaveCount(0);
    await width.fill("90");
    await expect(width).toHaveAccessibleDescription(new RegExp(range));
    const named = techCopy.profile.checkFigure(techCopy.profile.measurements.base_width_in);
    await expect(page.getByText(named, { exact: true })).toBeVisible();
    await expect(stepAction(page)).toBeDisabled();
    await width.fill("8");
    await expect(next(page)).toBeEnabled();
  });

  test("starts from the profile as it stands, names it, and sends no history where none was said", async ({ page }) => {
    const fake = await atTheProfile(page, { ...ROHITS_PROFILE, history: null });
    await expect(page.getByRole("radio", { name: techCopy.profile.stages.IV, exact: true })).toBeChecked();
    await expect(page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in })).toHaveValue("8");
    await next(page).click();
    await next(page).click();
    await next(page).click();

    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    expect(writesTo(fake, "profile")[0]?.body).toMatchObject({
      fit: { colour: "1B", product: "essential" },
      history: null,
      based_on: ROHITS_PROFILE.id,
    });
  });

  test("starts from what the client answered before the visit, and says so", async ({ page }) => {
    const fake = await atTheProfile(page, ANSWERS);
    await expect(page.getByText(techCopy.profile.fromClient, { exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: techCopy.profile.stages.V, exact: true })).toBeChecked();
    await expect(page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in })).toHaveValue("");
    await next(page).click();
    await next(page).click();
    const remedy = (name: string) => page.getByRole("button", { name, exact: true });
    await expect(remedy(techCopy.profile.remedies.minoxidil)).toHaveAttribute("aria-pressed", "true");
    await expect(remedy(techCopy.profile.remedies.transplant)).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("textbox", { name: techCopy.profile.history.skin })).toHaveValue("Allergic to latex");
    await next(page).click();

    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    expect(writesTo(fake, "profile")[0]?.body).toMatchObject({
      fit: { norwood_stage: "V" },
      history: ANSWERS.history,
      based_on: ANSWERS.id,
    });
  });

  // The phone opens a step on the card it kept, which may have been read before the client answered.
  test("fills in what is still blank from answers read once the step was begun", async ({ page }) => {
    const fake = await atTheProfile(page);
    await page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in }).fill("8");
    const stage = page.getByRole("radio", { name: techCopy.profile.stages.V, exact: true });
    await expect(stage).not.toBeChecked();
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).toContain('"base_width_in":"8"');

    // Read as the step stands open.
    fake.profile = { ...ANSWERS, fit: { ...ANSWERS.fit, norwood_stage: null } };
    fake.slowCardMs = 1500;
    await page.reload();
    await expect(page.getByText(techCopy.profile.newClient, { exact: true })).toBeVisible();
    await expect(page.getByText(techCopy.profile.fromClient, { exact: true })).toBeVisible();
    await expect(stage).not.toBeChecked();

    // And read before it is opened again.
    fake.slowCardMs = 0;
    const recorded = { ...ANSWERS.fit, grey_percent: 30 };
    fake.profile = { ...ANSWERS, id: "d0000000-0000-4000-8000-000000000003", fit: recorded };
    await page.reload();
    await expect(stage).toBeChecked();
    await expect(page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in })).toHaveValue("8");
    for (let pages = 0; pages < 3; pages += 1) await next(page).click();
    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    expect(writesTo(fake, "profile")[0]?.body).toMatchObject({
      fit: { norwood_stage: "V", base_width_in: 8, grey_percent: 30 },
      history: ANSWERS.history,
      based_on: fake.profile.id,
    });
  });

  test("puts the profile’s hair system, colour, adhesive and scalp on the card’s hair profile", async ({ page }) => {
    const fake = await fakeTech(page);
    fake.profile = ROHITS_PROFILE;
    await page.goto(`/jobs/${JOB_ID}`);
    const card = page.getByRole("region", { name: techCopy.steps.titles.profile });
    await expect(card.getByText("Mane Man Essential")).toBeVisible();
    await expect(card.getByText("10 × 8 in")).toBeVisible();
    await expect(card.getByText("#1B · 20% grey")).toBeVisible();
    await expect(card.getByText(techCopy.profile.attachments.tape, { exact: true })).toBeVisible();
    await expect(card.getByText("Dry at the crown")).toBeVisible();
  });
});
