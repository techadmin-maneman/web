// Board B's in-job steps under a gloved hand: one tap is one write, a label is
// checked before it can strand the close-out, the piece step takes what the
// pieces tab needs, and every step says where the technician is.

import { expectBoxRooms } from "../box-rooms.ts";
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { ANSWERS, JOB_ID, ROHITS_PROFILE, todayInIndia, type HairProfile } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { deviceRecordOnPhone, queuedOnPhone } from "./on-phone.ts";
import { startedThrough, writesTo, brassMarks } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { stepAction } from "./steps-fixtures.ts";
import { FIRST_BIRTH_YEAR, lastBirthYear } from "../../src/policy/birth-year.ts";

// The client's hair profile: what they are asked, then what is measured and matched, sent as one write, on no consent of
// its own (docs/decisions/0106-a-clients-hair-profile.md).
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
  const stageOf = (page: Page, stage: keyof typeof techCopy.profile.stages) =>
    page.getByRole("radio", { name: techCopy.profile.stages[stage], exact: true });
  const widthOf = (page: Page) => page.getByRole("textbox", { name: techCopy.profile.measurements.base_width_in });
  const lengthOf = (page: Page) => page.getByRole("textbox", { name: techCopy.profile.measurements.base_length_in });
  const skinOf = (page: Page) => page.getByRole("textbox", { name: techCopy.profile.history.skin });
  const headed = (page: Page, level: number, name: string) =>
    expect(page.getByRole("heading", { level, name, exact: true })).toBeVisible();

  /** The draft on the phone, rewritten as an earlier build could have left it. */
  async function keepDraftAs(page: Page, changed: object): Promise<void> {
    await page.evaluate(async (change) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open("mm-tech");
        request.onsuccess = () => {
          resolve(request.result);
        };
      });
      await new Promise<void>((resolve) => {
        const write = db.transaction("device", "readwrite");
        const kept = write.objectStore("device").get("profile_draft") as IDBRequest<object>;
        kept.onsuccess = () => {
          write.objectStore("device").put({ ...kept.result, ...change });
        };
        write.oncomplete = () => {
          resolve();
        };
      });
      db.close();
    }, changed);
  }

  /** From the first page, its stage chosen, to the second. */
  async function toTheMatch(page: Page): Promise<void> {
    await next(page).click();
    await headed(page, 1, techCopy.profile.match.title);
  }

  test("asks the client, then measures and matches, and sends them as one", async ({ page }) => {
    const fake = await atTheProfile(page);
    await headed(page, 2, techCopy.profile.askHead);
    expect(await axeViolations(page)).toEqual([]);
    await stageOf(page, "IV").click();
    await page.getByRole("button", { name: techCopy.profile.remedies.minoxidil }).click();
    await page.getByRole("button", { name: techCopy.profile.remedies.transplant }).click();
    await page.getByRole("textbox", { name: techCopy.profile.history.year }).fill("2019");
    await skinOf(page).fill("Dry at the crown");
    await toTheMatch(page);
    // A size reads length by width, so the length is asked first.
    await expect(page.getByRole("textbox").first()).toHaveAccessibleName(techCopy.profile.measurements.base_length_in);
    await lengthOf(page).fill("10");
    await widthOf(page).fill("8");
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
    await expect(grey).toHaveValue("0");
    await page.getByRole("radio", { name: techCopy.profile.densities["120"] }).click();
    await page.getByRole("radio", { name: "Mane Man Natural" }).click();
    await page.getByRole("radio", { name: techCopy.profile.attachments.tape, exact: true }).click();
    expect(await brassMarks(page)).toBe(1);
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

  test("asks their birth year at a demo, holds an impossible one back, keeps it as typed and sends it", async ({
    page,
  }) => {
    const { birthYear, birthYearRange, checkFigure } = techCopy.profile;
    const year = page.getByRole("textbox", { name: birthYear, exact: true });
    const wrong = page.getByText(birthYearRange(FIRST_BIRTH_YEAR, lastBirthYear(new Date().getFullYear())));
    const fake = await atTheProfile(page);
    await stageOf(page, "IV").click();
    // Half a year is not said to be wrong until the box is left.
    await year.pressSequentially("198");
    await expect(wrong).toBeHidden();
    await expect(next(page)).toBeDisabled();
    await year.blur();
    await expect(wrong).toBeVisible();
    await year.fill("1939");
    await expect(wrong).toBeVisible();
    await expect(page.getByText(checkFigure(birthYear))).toBeVisible();
    await expectBoxRooms(page, 3);
    expect(await axeViolations(page)).toEqual([]);
    await year.fill("1984");
    await expect(wrong).toBeHidden();
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).toContain('"birth_year":"1984"');
    await page.reload();
    await expect(year).toHaveValue("1984");
    await toTheMatch(page);
    await next(page).click();
    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    expect(writesTo(fake, "profile")[0]?.body).toMatchObject({ birth_year: 1984 });
  });

  test("opens on the birth year we hold, and sends it only where it was changed", async ({ page }) => {
    const year = page.getByRole("textbox", { name: techCopy.profile.birthYear, exact: true });
    const fake = await fakeTech(page);
    fake.type = "consultation";
    fake.profile = ROHITS_PROFILE;
    fake.birthYear = 1984;
    startedThrough(fake, "before_photos", "checklist", "consumables");
    await page.goto(`/jobs/${JOB_ID}/profile`);
    await expect(year).toHaveValue("1984");
    await toTheMatch(page);
    await next(page).click();
    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    expect(writesTo(fake, "profile")[0]?.body).not.toHaveProperty("birth_year");
  });

  test("opens a refused profile on the birth year as it was sent", async ({ page }) => {
    const fake = await fakeTech(page);
    fake.type = "consultation";
    fake.birthYear = 1990;
    startedThrough(fake, "before_photos", "checklist", "consumables");
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
    await queuedOnPhone(page, [
      {
        id: "01000000-0000-7000-8000-00000000000c",
        kind: "profile",
        route: "profile",
        body: { fit: ROHITS_PROFILE.fit, history: null, based_on: null, birth_year: 1984 },
        refused: { note: "invalid_request", fields: ["birth_year"] },
      },
    ]);
    await page.goto("/waiting");
    await page.getByRole("button", { name: techCopy.queue.correct }).click();
    const year = page.getByRole("textbox", { name: techCopy.profile.birthYear, exact: true });
    await expect(year).toHaveValue("1984");
    await year.fill("1985");
    await toTheMatch(page);
    await next(page).click();
    await expect.poll(() => writesTo(fake, "profile").at(-1)?.body).toMatchObject({ birth_year: 1985 });
  });

  test("does not ask it at a first fit", async ({ page }) => {
    const fake = await fakeTech(page);
    fake.type = "first_fit";
    startedThrough(fake, "before_photos", "piece", "checklist", "consumables");
    await page.goto(`/jobs/${JOB_ID}/profile`);
    await headed(page, 2, techCopy.profile.askHead);
    await expect(page.getByRole("textbox", { name: techCopy.profile.birthYear })).toHaveCount(0);
  });

  test("keeps the first page's title on one line and the demo's day beneath it, on every phone", async ({ page }) => {
    await atTheProfile(page, { ...ROHITS_PROFILE, measured_at: `${todayInIndia().slice(0, 4)}-07-01T05:00:00.000Z` });
    const title = page.getByRole("heading", { level: 2, name: techCopy.profile.checkHead });
    const day = page.getByText(techCopy.profile.fromConsultation("1 Jul"), { exact: true });
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 640 });
      const [head, from] = [await title.boundingBox(), await day.boundingBox()];
      expect(head?.height, `the title at ${String(width)}`).toBeLessThan(40);
      expect(from?.height, `the day at ${String(width)}`).toBeLessThan(40);
      expect(from?.x, `the day's edge at ${String(width)}`).toBe(head?.x);
      expect(from?.y, `the day's line at ${String(width)}`).toBeGreaterThanOrEqual(
        (head?.y ?? 0) + (head?.height ?? 0),
      );
    }
  });

  test("opens the second page at its top and on its name, the first read to its end on a short phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await atTheProfile(page, ROHITS_PROFILE);
    await skinOf(page).scrollIntoViewIfNeeded();
    await expect(page.getByRole("heading", { level: 2, name: techCopy.profile.checkHead })).not.toBeInViewport();
    await toTheMatch(page);
    await expect(page.getByText(techCopy.profile.sections.base, { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading", { level: 1, name: techCopy.profile.match.title })).toBeFocused();
  });

  test("keeps what was typed when the app closes part-way, and lets it go once sent", async ({ page }) => {
    const fake = await atTheProfile(page);
    await stageOf(page, "IV").click();
    await skinOf(page).fill("Dry at the crown");
    // Each page names the page after it, and the last the step after it.
    await expect(next(page)).toHaveText(techCopy.visit.next(techCopy.profile.match.title));
    await toTheMatch(page);
    await expect(next(page)).toHaveText(techCopy.visit.next(techCopy.steps.titles.outcome));
    await page.getByRole("radio", { name: "Mane Man Natural" }).click();
    await widthOf(page).fill("8");
    // The draft is written as it is typed; a slow phone may still be writing the last of it.
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).toContain('"base_width_in":"8"');

    await page.reload();
    await headed(page, 1, techCopy.profile.match.title);
    await expect(page.getByRole("radio", { name: "Mane Man Natural" })).toBeChecked();
    await expect(widthOf(page)).toHaveValue("8");
    await page.getByRole("button", { name: techCopy.steps.back }).click();
    await expect(stageOf(page, "IV")).toBeChecked();
    await expect(skinOf(page)).toHaveValue("Dry at the crown");

    await toTheMatch(page);
    await next(page).click();
    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    await page.goto(`/jobs/${JOB_ID}/profile`);
    await headed(page, 2, techCopy.profile.askHead);
    await expect(skinOf(page)).toHaveValue("");
  });

  test("opens a draft of an earlier build's pages on the first, as it was typed", async ({ page }) => {
    await atTheProfile(page);
    await stageOf(page, "IV").click();
    await skinOf(page).fill("Dry at the crown");
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).toContain("Dry at the crown");
    // "match" was a second page that did not ask for the measurements.
    for (const earlier of ["match", "history"]) {
      await keepDraftAs(page, { page: earlier });
      await page.reload();
      await headed(page, 1, techCopy.steps.titles.profile);
      await expect(stageOf(page, "IV")).toBeChecked();
      await expect(skinOf(page)).toHaveValue("Dry at the crown");
    }
    await toTheMatch(page);
  });

  test("opens a draft left on the second page on the first, where the first is not answered", async ({ page }) => {
    await atTheProfile(page);
    await stageOf(page, "IV").click();
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).not.toBeNull();
    await keepDraftAs(page, {
      page: "measure_and_match",
      history: { remedies: ["transplant"], year: "1890", skin: "" },
    });
    await page.reload();
    await headed(page, 1, techCopy.steps.titles.profile);
    const named = techCopy.profile.checkFigure(techCopy.profile.history.year);
    await expect(page.getByText(named, { exact: true })).toBeVisible();
    await expect(next(page)).toBeDisabled();
  });

  test("keeps Next dim until the Norwood stage is chosen", async ({ page }) => {
    await atTheProfile(page);
    await expect(page.getByText(techCopy.profile.chooseStage, { exact: true })).toBeVisible();
    await expect(stepAction(page)).toBeDisabled();
    await stageOf(page, "IV").click();
    await expect(next(page)).toBeEnabled();
  });

  test("keeps Next dim on a transplant's year out of its range, and says so", async ({ page }) => {
    await atTheProfile(page);
    await stageOf(page, "IV").click();
    await page.getByRole("button", { name: techCopy.profile.remedies.transplant }).click();
    const year = page.getByRole("textbox", { name: techCopy.profile.history.year });
    await year.fill("1890");
    const named = techCopy.profile.checkFigure(techCopy.profile.history.year);
    await expect(page.getByText(named, { exact: true })).toBeVisible();
    await expect(next(page)).toBeDisabled();
    await year.fill("2019");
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
    await atTheProfile(page, ROHITS_PROFILE);
    await toTheMatch(page);
    await expect(page.getByText(techCopy.profile.sections.baseHow)).toBeVisible();
    for (const key of ["base_width_in", "base_length_in"] as const) {
      const box = page.getByRole("textbox", { name: techCopy.profile.measurements[key] });
      await expect(box).toHaveAccessibleDescription(techCopy.profile.sections.baseHow);
    }
  });

  test("keeps Next dim on a figure out of its range, and says the range", async ({ page }) => {
    await atTheProfile(page, ROHITS_PROFILE);
    await toTheMatch(page);
    const width = widthOf(page);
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
    await headed(page, 2, techCopy.profile.checkHead);
    await expect(stageOf(page, "IV")).toBeChecked();
    await toTheMatch(page);
    await expect(widthOf(page)).toHaveValue("8");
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
    await headed(page, 2, techCopy.profile.checkHead);
    await expect(stageOf(page, "V")).toBeChecked();
    const remedy = (name: string) => page.getByRole("button", { name, exact: true });
    await expect(remedy(techCopy.profile.remedies.minoxidil)).toHaveAttribute("aria-pressed", "true");
    await expect(remedy(techCopy.profile.remedies.transplant)).toHaveAttribute("aria-pressed", "false");
    await expect(skinOf(page)).toHaveValue("Allergic to latex");
    await toTheMatch(page);
    await expect(widthOf(page)).toHaveValue("");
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
    await skinOf(page).fill("Dry at the crown");
    const stage = stageOf(page, "V");
    await expect(stage).not.toBeChecked();
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).toContain("Dry at the crown");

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
    await expect(skinOf(page)).toHaveValue("Dry at the crown");
    await toTheMatch(page);
    await next(page).click();
    await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
    expect(writesTo(fake, "profile")[0]?.body).toMatchObject({
      fit: { norwood_stage: "V", grey_percent: 30 },
      history: { remedies: ANSWERS.history?.remedies, skin_and_allergies: "Dry at the crown" },
      based_on: fake.profile.id,
    });
  });

  test("puts the profile’s hair patch, colour, adhesive and scalp on the card’s hair profile", async ({ page }) => {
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
