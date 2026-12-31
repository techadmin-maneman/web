// The service of a patch we did not supply (docs/decisions/0406-service-your-own-patch.md): its tasks wait until the
// client has accepted one line in their app, and a patch too worn to work on closes the visit with its photograph, what
// was paid on its way back.

import type { Page } from "@playwright/test";
import {
  atRisk,
  capture,
  changed,
  closeOut,
  onePhoto,
  ownPatch,
  profile,
  queue,
  safety,
  steps,
  today,
  visit,
  whatStopped,
} from "../../apps/tech/src/content.ts";
import { toHindi } from "../../apps/tech/src/lang/hindi.ts";
import { plain } from "../../test/node/front-ends/plain-text.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { JOB_ID, ROHITS_PROFILE, todayInIndia } from "./fixtures.ts";
import { atTheDoor, deviceRecordOnPhone, heldOnPhone } from "./on-phone.ts";
import { ago, shots, startedThrough, stepAction, throughTheTasks, writesTo } from "./steps-fixtures.ts";

const copy = steps.cannotService;
const NOT_ASKED: Fake["ownPatch"] = { accepted_at: null, asked_at: null, asks: 0, price: null };
const ASKED: Fake["ownPatch"] = { accepted_at: null, asked_at: ago(1), asks: 1, price: null };
const ACCEPTED: Fake["ownPatch"] = { accepted_at: ago(2 * 24 * 60), asked_at: null, asks: 0, price: null };

async function openTheService(page: Page, fake: Fake, standing: Fake["ownPatch"]): Promise<void> {
  fake.type = "service";
  fake.service = { tier: "own_patch", name: "Service, your own hair patch" };
  fake.ownPatch = standing;
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await expect(page.getByRole("heading", { level: 1, name: steps.checklistTitles.service })).toBeVisible();
}

async function onTheService(page: Page, standing: Fake["ownPatch"]): Promise<Fake> {
  const fake = await fakeTech(page);
  await openTheService(page, fake, standing);
  return fake;
}

const asked = (page: Page) => page.getByRole("status").filter({ hasText: ownPatch.waiting });
/** The card, read again as the step listens. */
const cardRead = (page: Page) =>
  page.waitForResponse((answer) => answer.url().endsWith(`/api/tech/jobs/${JOB_ID}`) && answer.ok());
const tasks = (page: Page) => page.getByText(/^Task \d+\sof \d+$/);

const sheetOf = (page: Page) => page.getByRole("dialog", { name: copy.title });
const closeOf = (page: Page) => sheetOf(page).getByRole("button", { name: copy.close.prepaid });

/** The refund's own question, over the sheet. */
const yes = (page: Page) => sheetOf(page).last().getByRole("button", { name: copy.close.prepaid });

/** Closes the visit from the sheet, and says yes to the refund. */
async function closeIt(page: Page): Promise<void> {
  await closeOf(page).click();
  await yes(page).click();
}

async function takeIt(page: Page): Promise<void> {
  await sheetOf(page).getByRole("button", { name: copy.take, exact: true }).click();
  const camera = page.getByRole("dialog", { name: copy.camera.title });
  await expect(camera.getByText(copy.camera.prompt)).toBeVisible();
  await camera.getByRole("button", { name: onePhoto.shutter }).click();
  await expect(sheetOf(page).getByText(/^Taken /)).toBeVisible();
}

test.describe("waiting for the client to accept", () => {
  test("asks once as the step opens, holds the tasks, and goes on as the client accepts", async ({ page }) => {
    const fake = await onTheService(page, NOT_ASKED);
    await expect(asked(page)).toContainText(ownPatch.waitingLine);
    await expect(page.getByText(ownPatch.line)).toBeVisible();
    await expect(stepAction(page)).toBeDisabled();
    await expect(tasks(page)).toHaveCount(0);
    await expect.poll(() => writesTo(fake, "own-patch-request").length).toBe(1);
    // Nor once the phone has let the ask go, before the card has been read again.
    await cardRead(page);
    await cardRead(page);
    expect(writesTo(fake, "own-patch-request")).toHaveLength(1);
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole("button", { name: ownPatch.sendAgain }).click();
    await expect.poll(() => writesTo(fake, "own-patch-request").length).toBe(2);

    const again = page.getByRole("button", { name: ownPatch.sendAgain });
    await expect(again).toBeEnabled();
    await again.focus();
    fake.ownPatch = { accepted_at: new Date().toISOString(), asked_at: ago(0), asks: 2, price: null };
    await expect(tasks(page)).toHaveText(visit.task(1, 3), { timeout: 10_000 });
    await expect(stepAction(page)).toBeEnabled();
    // The button the focus was on went with the wait.
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });

  test("asks once alone where the API would not take the ask", async ({ page }) => {
    const fake = await fakeTech(page);
    const refused: string[] = [];
    page.on("response", (answer) => {
      if (answer.url().endsWith("/own-patch-request")) refused.push(String(answer.status()));
    });
    fake.closedByOps = true;
    await openTheService(page, fake, NOT_ASKED);
    await expect.poll(() => refused).toEqual(["409"]);
    await cardRead(page);
    await cardRead(page);
    expect(refused).toEqual(["409"]);
  });

  test("asks nobody again by itself, and says with no signal that the ask is still on the phone", async ({
    page,
    context,
  }) => {
    const fake = await onTheService(page, ASKED);
    await expect(asked(page)).toBeVisible();
    expect(writesTo(fake, "own-patch-request")).toEqual([]);
    fake.online = false;
    await context.setOffline(true);
    await page.getByRole("button", { name: ownPatch.sendAgain }).click();
    await expect(asked(page)).toContainText(today.sync.offline(1));
    await expect(page.getByRole("button", { name: ownPatch.sendAgain })).toBeDisabled();
  });

  test("leaves an SOS being held alone as the client accepts", async ({ page }) => {
    await atTheDoor(page);
    const fake = await onTheService(page, ASKED);
    await page.getByRole("button", { name: safety.open }).click();
    const sheet = page.getByRole("dialog", { name: safety.title });
    const sos = sheet.getByRole("button", { name: new RegExp(`^${safety.sos}`) });
    await cardRead(page);
    // Held from three seconds after a read of the card, so the next, five after it, lands under the finger.
    await page.waitForTimeout(3_000);
    await sos.hover();
    await page.mouse.down();
    fake.ownPatch = ACCEPTED;
    await page.waitForTimeout(3_400);
    await page.mouse.up();
    await expect(tasks(page)).toHaveText(visit.task(1, 3));
    await expect(sheet.getByText(safety.sentBody)).toBeVisible();
    expect(writesTo(fake, "sos")).toHaveLength(1);
  });

  test("closes a patch that can’t be serviced without it", async ({ page }) => {
    const fake = await onTheService(page, ASKED);
    await page.getByRole("button", { name: copy.action }).click();
    await takeIt(page);
    await closeIt(page);
    await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.not_serviced })).toBeVisible();
    await expect.poll(() => writesTo(fake, "outcome").length).toBe(1);
  });

  test("keeps the sheet of one that can’t be open as the client accepts", async ({ page }) => {
    const fake = await onTheService(page, ASKED);
    await page.getByRole("button", { name: copy.action }).click();
    await takeIt(page);
    fake.ownPatch = ACCEPTED;
    await expect(tasks(page)).toHaveText(visit.task(1, 3), { timeout: 10_000 });
    await expect(sheetOf(page).getByText(/^Taken /)).toBeVisible();
  });
});

test.describe("a patch that can’t be serviced", () => {
  test("closes with a photograph of the patch, and says the client is refunded", async ({ page }) => {
    const fake = await onTheService(page, ACCEPTED);
    await page.getByRole("button", { name: copy.action }).click();
    await expect(sheetOf(page).getByText(copy.notTaken)).toBeVisible();
    await closeOf(page).click();
    await expect(sheetOf(page).locator("[data-missing]")).toHaveText(new RegExp(copy.photo));
    await expect(sheetOf(page).getByRole("button", { name: copy.take, exact: true })).toBeFocused();
    expect(writesTo(fake, "outcome")).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);

    await takeIt(page);
    await expect(sheetOf(page).locator("[data-missing]")).toHaveCount(0);
    await closeOf(page).click();
    const question = sheetOf(page).last();
    await expect(question).toContainText(copy.body.prepaid);
    expect(await axeViolations(page)).toEqual([]);
    await question.getByRole("button", { name: steps.cancel, exact: true }).click();
    await expect(sheetOf(page)).toHaveCount(1);
    expect(writesTo(fake, "outcome")).toEqual([]);
    await closeIt(page);
    await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.not_serviced })).toBeVisible();
    await expect(page.getByText(closeOut.givenBack.prepaid, { exact: true })).toBeVisible();
    await expect
      .poll(() => writesTo(fake, "outcome").at(-1)?.body)
      .toEqual({
        outcome: "partial",
        reason: "cannot_service",
        cannot_service: true,
      });
    expect(fake.photos).toEqual(["after-hair"]);
  });

  test("gives its sheet's buttons a finger's width in Hindi, whose word for Take is two letters", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("mm-tech-language", "hi");
    });
    const inHindi = (words: string) => ({ name: toHindi(plain(words)), exact: true });
    const fake = await fakeTech(page);
    fake.type = "service";
    fake.service = { tier: "own_patch", name: "Service, your own hair patch" };
    fake.ownPatch = ACCEPTED;
    startedThrough(fake, "before_photos");
    await page.goto(`/jobs/${JOB_ID}/checklist`);
    await page.getByRole("button", inHindi(copy.action)).click();
    const take = page.getByRole("dialog", inHindi(copy.title)).getByRole("button", inHindi(copy.take));
    await expect.poll(async () => (await take.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(48);
  });

  test("is not closed by a second tap on the shutter, where the button that closes the visit comes to stand", async ({
    page,
  }) => {
    const fake = await onTheService(page, ACCEPTED);
    await page.getByRole("button", { name: copy.action }).click();
    await sheetOf(page).getByRole("button", { name: copy.take, exact: true }).click();
    const shutter = page.getByRole("button", { name: onePhoto.shutter });
    await expect(shutter).toBeEnabled();
    const box = await shutter.boundingBox();
    if (box === null) throw new Error("no shutter");
    const spot = [box.x + box.width / 2, box.y + box.height / 2] as const;
    // One finger tapping on until the sheet is back, and once more.
    const taken = sheetOf(page).getByText(/^Taken /);
    while (!(await taken.isVisible())) await page.mouse.click(...spot);
    await page.mouse.click(...spot);
    await page.waitForTimeout(600);
    expect(writesTo(fake, "outcome")).toEqual([]);
    const under = await closeOf(page).evaluate(
      (button, [x, y]) => button.contains(document.elementFromPoint(x, y)),
      spot,
    );
    expect(under).toBe(true);
    // Another tap, now the sheet can be read, asks; and only its own answer closes the visit.
    await page.mouse.click(...spot);
    await expect(sheetOf(page)).toHaveCount(2);
    await page.waitForTimeout(600);
    expect(writesTo(fake, "outcome")).toEqual([]);
    await yes(page).click();
    await expect.poll(() => writesTo(fake, "outcome").length).toBe(1);
  });

  for (const badge of ["credit", "free"] as const) {
    test(`says nothing of a refund where the visit is ${badge}`, async ({ page }) => {
      const fake = await fakeTech(page);
      fake.badge = badge;
      await openTheService(page, fake, ACCEPTED);
      await page.getByRole("button", { name: copy.action }).click();
      // What they get back, where they get anything.
      const back = badge === "credit" ? [copy.body.credit] : [];
      await expect(sheetOf(page).locator("p")).toHaveText(back);
      await takeIt(page);
      await sheetOf(page).getByRole("button", { name: copy.close[badge] }).click();
      // What they get back is asked first; free, there is nothing to ask.
      if (badge === "credit") {
        await expect(sheetOf(page).last()).toContainText(copy.body.credit);
        await sheetOf(page).last().getByRole("button", { name: copy.close[badge] }).click();
      }
      await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.not_serviced })).toBeVisible();
      const payment = page.getByText(closeOut.paymentRow, { exact: true });
      const givenBack = closeOut.givenBack[badge];
      await expect(payment).toHaveCount(givenBack === null ? 0 : 1);
      if (givenBack !== null) await expect(page.getByText(givenBack, { exact: true })).toBeVisible();
    });
  }

  test("counts a photograph taken and put away as nothing to send", async ({ page }) => {
    // A phone that promises to keep nothing warns of unsent work, which this is not.
    await page.addInitScript(() => {
      const storage = navigator.storage as { persist?: () => Promise<boolean> } | undefined;
      if (storage !== undefined) storage.persist = () => Promise.resolve(false);
    });
    await onTheService(page, ACCEPTED);
    await page.getByRole("button", { name: copy.action }).click();
    await takeIt(page);
    await sheetOf(page).getByRole("button", { name: copy.dismiss, exact: true }).click();
    expect((await heldOnPhone(page)).frames).toBe(1);
    await page.goto("/waiting");
    await expect(page.getByText(queue.nothing)).toBeVisible();
    await expect(page.getByText(queue.taken(1, 5))).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByText(today.sync.synced)).toBeVisible();
    await expect(page.getByText(atRisk.title)).toHaveCount(0);
  });

  test("is offered on the first task alone, and lets its photograph go where the service goes ahead", async ({
    page,
  }) => {
    const fake = await onTheService(page, ACCEPTED);
    await page.getByRole("button", { name: copy.action }).click();
    await takeIt(page);
    await sheetOf(page).getByRole("button", { name: copy.dismiss, exact: true }).click();
    await throughTheTasks(page);
    await expect(page.getByRole("button", { name: copy.action })).toHaveCount(0);
    await stepAction(page).click();
    await expect(page.getByRole("heading", { level: 1, name: steps.titles.consumables })).toBeVisible();
    await page.goto(`/jobs/${JOB_ID}/after-photos`);
    await expect(page.getByText(capture.taking(1, "front"), { exact: true })).toBeVisible();
    expect(fake.photos).toEqual([]);
  });

  test("is not offered again on tasks opened once they are done", async ({ page }) => {
    const fake = await onTheService(page, ACCEPTED);
    await expect(page.getByRole("button", { name: copy.action })).toBeVisible();
    startedThrough(fake, "checklist");
    await page.goto(`/jobs/${JOB_ID}/checklist`);
    await expect(tasks(page)).toHaveText(visit.task(1, 3));
    await expect(page.getByRole("button", { name: copy.action })).toHaveCount(0);
  });

  test("keeps the after photographs on the phone where the tasks are gone through again after them", async ({
    page,
    context,
  }) => {
    const fake = await onTheService(page, ACCEPTED);
    startedThrough(fake, "checklist", "consumables");
    await page.goto(`/jobs/${JOB_ID}/after-photos`);
    const shutter = page.getByRole("button", { name: capture.take });
    await expect(shutter).toBeEnabled();
    fake.online = false;
    await context.setOffline(true);
    for (let angle = 1; angle <= 5; angle += 1) {
      await shutter.click();
      await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: capture.finish }).click();
    await page.getByRole("button", { name: queue.back }).click();
    await page.getByRole("link", { name: new RegExp(visit.screens.service) }).click();
    await throughTheTasks(page);
    await stepAction(page).click();
    await expect(tasks(page)).toHaveCount(0);
    expect((await heldOnPhone(page)).frames).toBe(5);
  });
});

test.describe("a close whose photograph the API would not take", () => {
  const REFUSED = whatStopped({ note: "photo_rejected", fields: [], unserviced: true });

  /** Closed, its photograph refused, and opened again from Pending uploads to be put right. */
  async function putRight(page: Page, standing: Fake["ownPatch"]): Promise<Fake> {
    const fake = await onTheService(page, standing);
    fake.refusedPhoto = "after-hair";
    await page.getByRole("button", { name: copy.action }).click();
    await takeIt(page);
    await closeIt(page);
    await page.getByRole("button", { name: changed.open }).click();
    // Its photograph goes with the close: one thing to put right, and no set of five half taken.
    await expect(page.getByText(queue.states.failed)).toHaveCount(1);
    await expect(page.getByText(queue.taken(1, 5))).toHaveCount(0);
    await expect(page.getByText(REFUSED, { exact: true })).toBeVisible();
    fake.refusedPhoto = null;
    await page.getByRole("button", { name: queue.correct }).click();
    // Opened where it is put right, saying what stopped it.
    await expect(sheetOf(page)).toContainText(REFUSED);
    await expect(sheetOf(page).getByText(copy.notTaken)).toBeVisible();
    return fake;
  }

  test("closes once it is taken again", async ({ page }) => {
    const fake = await putRight(page, ACCEPTED);
    await takeIt(page);
    // Said of the photograph before, never of this one.
    await expect(sheetOf(page).getByText(REFUSED)).toHaveCount(0);
    await closeIt(page);
    await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.not_serviced })).toBeVisible();
    await expect.poll(() => writesTo(fake, "outcome").length).toBe(1);
  });

  test("is put right from the visit’s plan on its tasks, never on the outcome", async ({ page }) => {
    await putRight(page, ACCEPTED);
    await page.goto(`/jobs/${JOB_ID}/plan`);
    const row = (title: string) => page.getByRole("listitem").filter({ hasText: title });
    await expect(row(visit.screens.service)).toContainText(visit.plan.needsFix);
    await expect(row(visit.screens.outcome)).not.toContainText(visit.plan.needsFix);
    await page.getByRole("button", { name: new RegExp(`^${visit.plan.needsFix}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/checklist$`));
    await expect(sheetOf(page)).toContainText(REFUSED);
  });

  test("is let go where the service goes ahead, and holds back nothing after it", async ({ page }) => {
    const fake = await putRight(page, ACCEPTED);
    await sheetOf(page).getByRole("button", { name: copy.dismiss, exact: true }).click();
    // On to the second task and back to the first, the sheet put away stays away.
    await stepAction(page).click();
    await page.getByRole("button", { name: steps.back }).click();
    await expect(page.getByRole("button", { name: copy.action })).toBeVisible();
    await expect(sheetOf(page)).toHaveCount(0);
    await throughTheTasks(page);
    await stepAction(page).click();
    await expect(page.getByRole("heading", { level: 1, name: steps.titles.consumables })).toBeVisible();
    await expect.poll(() => writesTo(fake, "checklist").length).toBe(1);
    await expect.poll(async () => (await heldOnPhone(page)).outbox).toBe(0);
    expect(writesTo(fake, "outcome")).toEqual([]);
    await page.goto(`/jobs/${JOB_ID}/done`);
    await expect(page.getByText(closeOut.notClosed)).toBeVisible();
  });

  test("is let go where the client is asked again, so the ask reaches them", async ({ page }) => {
    const fake = await putRight(page, ASKED);
    await sheetOf(page).getByRole("button", { name: copy.dismiss, exact: true }).click();
    await page.getByRole("button", { name: ownPatch.sendAgain }).click();
    await expect.poll(() => writesTo(fake, "own-patch-request").length).toBe(1);
    expect(writesTo(fake, "outcome")).toEqual([]);
    await page.getByRole("button", { name: copy.action }).click();
    await expect(sheetOf(page).getByText(copy.notTaken)).toBeVisible();
    await expect(sheetOf(page).getByText(REFUSED)).toHaveCount(0);
  });
});

for (const recorded of [false, true]) {
  test(`a close our end kept failing goes again as it was, its photograph already with us${recorded ? ", recorded or not" : ""}`, async ({
    page,
  }) => {
    const STOPPED = whatStopped({ note: "stuck", fields: [], unserviced: true });
    await page.clock.install({ time: new Date(`${todayInIndia()}T04:05:00.000Z`) });
    const fake = await onTheService(page, ACCEPTED);
    const sent: (string | null)[] = [];
    const failing = `**/api/tech/jobs/${JOB_ID}/outcome`;
    await page.route(failing, async (route) => {
      sent.push(await route.request().headerValue("X-Client-Event-Id"));
      await route.fulfill({ status: 500, json: { error: { code: "internal_error", request_id: "1a2b", fields: [] } } });
    });
    await page.getByRole("button", { name: copy.action }).click();
    await takeIt(page);
    await closeIt(page);
    await expect.poll(() => sent.length).toBe(1);
    // A day on the phone, and it stops.
    await page.clock.fastForward(25 * 60 * 60_000);
    await expect.poll(() => sent.length).toBe(2);
    expect(await heldOnPhone(page)).toMatchObject({ outbox: 1, frames: 0 });
    // Its answer alone may have been lost, and the card then comes back closed.
    if (recorded) fake.progress = { ...fake.progress, outcome: "partial" };

    await page.goto(`/jobs/${JOB_ID}/plan`);
    await page.getByRole("button", { name: new RegExp(`^${visit.plan.needsFix}`) }).click();
    // It never reached ops, so nothing says they would not take it.
    await expect(sheetOf(page)).toContainText(visit.unsent);
    await expect(sheetOf(page)).not.toContainText(visit.refused);
    await expect(sheetOf(page)).toContainText(STOPPED);
    await expect(sheetOf(page).getByText(copy.taken(null), { exact: true })).toBeVisible();
    await expect(sheetOf(page).getByRole("button", { name: copy.take, exact: true })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);

    if (recorded) {
      // Put away, it leaves a visit that has closed for its job, and never for the tasks.
      await sheetOf(page).getByRole("button", { name: copy.dismiss, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}$`));
      await page.goto(`/jobs/${JOB_ID}/checklist`);
    }
    await page.unroute(failing);
    // Sent, the sheet stands as it was until the next screen, and never asks for the photograph again.
    await page.evaluate((words) => {
      new MutationObserver(() => {
        if (document.body.textContent.includes(words)) document.documentElement.dataset.asked = "again";
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    }, copy.notTaken);
    await closeIt(page);
    await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.not_serviced })).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-asked");
    await expect.poll(() => writesTo(fake, "outcome").map((write) => write.eventId)).toEqual([sent[0]]);
  });
}

// The hair profile and the patch's details are taken at each service of it, and its close asks nothing of it
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).
test.describe("the hair profile at the service", () => {
  const { patch, match, sayPatch, sections } = profile;

  async function atTheProfile(page: Page, recorded: Fake["currentPatch"] = null): Promise<Fake> {
    const fake = await fakeTech(page);
    fake.type = "service";
    fake.service = { tier: "own_patch", name: "Service, your own hair patch" };
    fake.ownPatch = ACCEPTED;
    fake.profile = ROHITS_PROFILE;
    fake.currentPatch = recorded;
    startedThrough(fake, "before_photos", "checklist", "consumables");
    await page.goto(`/jobs/${JOB_ID}/profile`);
    await stepAction(page).click();
    await expect(page.getByRole("heading", { level: 1, name: match.title })).toBeVisible();
    return fake;
  }

  const notKnown = (page: Page, box: string) =>
    page.getByRole("group", { name: box, exact: true }).getByRole("button", { name: patch.notKnown });
  const typed = (page: Page, kind: "mono" | "not_known") =>
    page
      .getByRole("radiogroup", { name: patch.type, exact: true })
      .getByRole("radio", { name: steps.currentPatch.kinds[kind], exact: true });

  test("needs the brand, type and month, each of which may be not known", async ({ page }) => {
    const fake = await atTheProfile(page);
    await expect(page.getByRole("radiogroup", { name: sections.product, exact: true })).toHaveCount(0);
    await expect(page.getByText(sayPatch, { exact: true })).toBeVisible();
    await expect(stepAction(page)).toBeDisabled();
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole("textbox", { name: patch.brand }).fill("Norvane");
    await typed(page, "mono").click();
    await expect(stepAction(page)).toBeDisabled();
    await notKnown(page, patch.fitted).click();
    await expect(page.getByLabel(patch.fitted, { exact: true }).and(page.locator("input"))).toBeDisabled();
    await expect(stepAction(page)).toBeEnabled();
    // Taken back, what was typed is there again.
    await notKnown(page, patch.brand).click();
    await expect(page.getByRole("textbox", { name: patch.brand })).toHaveValue("");
    await notKnown(page, patch.brand).click();
    await expect(page.getByRole("textbox", { name: patch.brand })).toHaveValue("Norvane");
    await notKnown(page, patch.brand).click();
    await typed(page, "not_known").click();

    await stepAction(page).click();
    await expect
      .poll(() => writesTo(fake, "profile").at(-1)?.body)
      .toMatchObject({ hair_patch: { brand: null, kind: "not_known", fitted_month: null } });
    await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/after-photos$`));
  });

  test("starts from what is on record, and keeps what is typed through a reload", async ({ page }) => {
    const recorded = { kind: "mono", brand: "Norvane", fitted_month: "2026-04", last_service_date: null } as const;
    const fake = await atTheProfile(page, recorded);
    await expect(page.getByRole("textbox", { name: patch.brand })).toHaveValue("Norvane");
    await expect(typed(page, "mono")).toBeChecked();
    const month = page.getByLabel(patch.fitted, { exact: true }).and(page.locator("input"));
    await expect(month).toHaveValue(/^Apr\s2026$/);
    await month.fill("2026-05");
    await month.blur();
    await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).toContain("2026-05");
    await page.reload();
    await expect(month).toHaveValue(/^May\s2026$/);
    await stepAction(page).click();
    await expect
      .poll(() => writesTo(fake, "profile").at(-1)?.body)
      .toMatchObject({ hair_patch: { brand: "Norvane", kind: "mono", fitted_month: "2026-05" } });
  });

  test("is followed by a close that asks nothing of it", async ({ page }) => {
    const fake = await atTheProfile(page);
    startedThrough(fake, "before_photos", "checklist", "consumables", "profile", "after_photos");
    await page.goto(`/jobs/${JOB_ID}/outcome`);
    await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
    await expect(page.getByText(steps.currentPatch.title, { exact: true })).toHaveCount(0);
    await stepAction(page).click();
    await expect.poll(() => writesTo(fake, "outcome").at(-1)?.body).toEqual({ outcome: "done" });
  });
});
