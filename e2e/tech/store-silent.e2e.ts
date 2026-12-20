// A phone whose own store stops, as an iPhone's can after a sleep (apps/tech/src/store/db.ts): the visit goes on from
// the API's card, the app says nothing is being saved and claims nothing is, and loading it again mends it.

import type { Locator, Page } from "@playwright/test";
import {
  atRisk,
  broken,
  capture,
  closeOut,
  interrupted,
  job,
  me,
  notHome,
  onePhoto,
  profile,
  queue,
  session,
  signIn,
  signOff,
  steps,
  today,
  unsaved,
  visit,
} from "../../apps/tech/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { JOB_ID, ROHITS_PIECE, ROHITS_PROFILE, type Step } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { atTheDoor, keepPhotographsThatWillNotGoUp, queuedOnPhone, silence } from "./on-phone.ts";
import { startedThrough, stepAction, writesTo } from "./steps-fixtures.ts";

/** From here until the page is loaded again, the store refuses every write, and every read too unless told writes alone. */
function refuse(what: "everything" | "writes"): void {
  const refused = () => {
    throw new DOMException("the store is gone", "UnknownError");
  };
  Object.assign(IDBObjectStore.prototype, { put: refused, add: refused, delete: refused });
  if (what === "writes") return;
  const asks = { get: refused, getAll: refused, getKey: refused };
  Object.assign(IDBObjectStore.prototype, asks);
  Object.assign(IDBIndex.prototype, asks);
}

/** Holds the phone's whole store for a moment, as a slow phone does: every ask waits its turn behind this one. */
async function holdTheStore(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    (held) =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open("mm-tech");
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction([...db.objectStoreNames], "readwrite");
          const until = Date.now() + held;
          const again = () => {
            resolve();
            if (Date.now() < until) transaction.objectStore("device").count().onsuccess = again;
            else db.close();
          };
          again();
        };
      }),
    ms,
  );
}

const unsavedLine = (page: Page) => page.getByRole("alert").filter({ hasText: unsaved.line });

async function onThePlan(page: Page): Promise<Fake> {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.profile = ROHITS_PROFILE;
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}/plan`);
  await expect(stepAction(page).last()).toBeVisible();
  return fake;
}

test("opens the next step all the same, its head whole, and says the phone is not saving", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.evaluate(silence);
  await stepAction(page).last().click();
  // The store's own time runs out first: three seconds, then two.
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(visit.step(3, 4))).toBeVisible();
  const said = unsavedLine(page);
  await expect(said).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // Nothing is sent that the phone could not keep, and what they chose stays on the screen.
  await stepAction(page).click();
  await page.getByRole("radio", { name: profile.colours["2"], exact: true }).click();
  await stepAction(page).click();
  await page.waitForTimeout(3_000);
  await expect(page.getByRole("radio", { name: profile.colours["2"], exact: true })).toBeChecked();
  await expect(said).toBeVisible();
  expect(writesTo(fake, "profile")).toEqual([]);

  await said.getByRole("button", { name: broken.reload }).click();
  await expect(said).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible();
  await stepAction(page).click();
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
});

/** Another of the app's screens, opened without loading the app again. */
async function openWithin(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

test("opens Today on the day's jobs, and no screen says all is synced, uploaded or saved", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.evaluate(silence);
  await openWithin(page, "/");
  await expect(page.getByRole("heading", { level: 1, name: today.jobs(3) })).toBeVisible();
  await expect(unsavedLine(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(today.sync.synced, { exact: true })).toHaveCount(0);

  await openWithin(page, "/waiting");
  await expect(page.getByText(broken.message, { exact: true })).toBeVisible();
  await expect(page.getByText(queue.nothing, { exact: true })).toHaveCount(0);
  await expect(page.getByText(queue.noneWaiting, { exact: true })).toHaveCount(0);
  // Loading the app again is the one way on, and the line above says it.
  await expect(page.getByRole("main").getByRole("button", { name: queue.retry })).toHaveCount(0);

  await openWithin(page, "/me");
  await expect(page.getByRole("link", { name: me.pending })).toHaveText(me.pending);
  await page.getByRole("button", { name: me.signOut }).click();
  const leaving = page.getByRole("dialog", { name: me.sheet.title });
  await expect(leaving).toContainText(me.sheet.unknown);
  await expect(leaving).not.toContainText(me.sheet.uploaded);
  await leaving.getByRole("button", { name: me.sheet.cancel }).click();

  startedThrough(fake);
  await openWithin(page, `/jobs/${JOB_ID}/before-photos`);
  await expect(page.getByRole("button", { name: capture.take })).toBeVisible();
  await expect(page.getByText(capture.saved, { exact: true })).toHaveCount(0);
});

test("says so above the sign-in, where it cannot tell who they are without signal", async ({ page }) => {
  await onThePlan(page);
  await page.addInitScript(silence);
  await page.route("**/api/**", (route) => route.abort());
  await page.reload();
  await expect(unsavedLine(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: signIn.title })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("says it of a store that refuses, as of one that does not answer, and of no signal says that alone", async ({
  page,
  context,
}) => {
  const fake = await onThePlan(page);
  await page.evaluate(refuse, "everything" as const);
  await openWithin(page, "/");
  await expect(unsavedLine(page)).toBeVisible();

  const alone = async () => {
    await expect(page.getByText(today.offline.title, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(today.offline.bar, { exact: true })).toHaveCount(0);
  };
  // The camera opens on the API's card, so it is opened while there is signal to read it.
  startedThrough(fake);
  await openWithin(page, `/jobs/${JOB_ID}/before-photos`);
  const shutter = page.getByRole("button", { name: capture.take });
  await expect(shutter).toBeVisible();
  fake.online = false;
  await context.setOffline(true);
  await alone();
  await expect(shutter).toBeVisible();
  await openWithin(page, "/me");
  await alone();
  // The day as the app last had it, though neither the API nor the phone answers now.
  await openWithin(page, "/");
  await alone();
  await expect(page.getByRole("heading", { level: 1, name: today.jobs(3) })).toBeVisible({ timeout: 15_000 });
  expect(await axeViolations(page)).toEqual([]);
});

test("goes on saying it where the phone reads but keeps nothing, and sends nothing twice", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.evaluate(refuse, "writes" as const);
  await stepAction(page).last().click();
  await expect(unsavedLine(page)).toBeVisible();
  for (const path of ["/", "/me", "/waiting", `/jobs/${JOB_ID}`]) {
    await openWithin(page, path);
    await page.waitForTimeout(1_000);
    await expect(unsavedLine(page)).toBeVisible();
  }
  expect(fake.writes).toEqual([]);
});

test("still shows the visits ops sent back, and says how much signing out would lose", async ({ page }) => {
  const fake = await onThePlan(page);
  fake.sentBack = [{ kind: "checklist", reason: "Tick the scalp check.", sent_at: new Date().toISOString() }];
  await keepPhotographsThatWillNotGoUp(page, "before");
  await page.goto("/me");
  await expect(page.getByRole("link", { name: me.pending })).toContainText("1");

  await page.evaluate(silence);
  await openWithin(page, "/");
  await expect(unsavedLine(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(today.toFix(1))).toBeVisible();
  await openWithin(page, "/me");
  await page.getByRole("button", { name: me.signOut }).click();
  await expect(page.getByRole("dialog", { name: me.sheet.title })).toContainText(me.sheet.lost(1));
  await page.getByRole("dialog").getByRole("button", { name: me.sheet.cancel }).click();

  // Pending uploads says whose work it is and how much, and not that any of it is on its way.
  await openWithin(page, "/waiting");
  const work = page.getByRole("main").getByRole("listitem");
  await expect(work).toContainText(queue.setOf("Rohit M.", queue.phasesAfter.before));
  await expect(work).toContainText(queue.photos(5));
  await expect(work).not.toContainText(queue.states.uploading);
  await expect(work.getByRole("progressbar")).toHaveCount(0);
  await expect(work.getByRole("button")).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

test("counts a visit's photographs with none said to be on its way, nor that signal would save them", async ({
  page,
}) => {
  // A phone that will not promise to keep its store, so Today says what that could lose.
  await page.addInitScript(() => {
    Object.assign(navigator.storage, { persist: () => Promise.resolve(false) });
  });
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: today.jobs(3) })).toBeVisible();
  await keepPhotographsThatWillNotGoUp(page, "after");
  await page.goto("/");
  await expect(page.getByText(atRisk.title)).toBeVisible();
  await openWithin(page, `/jobs/${JOB_ID}/outcome`);
  const photographs = page.getByText(steps.outcome.photos, { exact: true }).locator("xpath=following-sibling::dd");
  await expect(photographs).toHaveText(steps.outcome.uploading(10));

  await page.evaluate(silence);
  await openWithin(page, "/");
  await expect(unsavedLine(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1, name: today.jobs(3) })).toBeVisible();
  await expect(page.getByText(atRisk.title)).toHaveCount(0);
  await openWithin(page, `/jobs/${JOB_ID}/outcome`);
  await expect(photographs).toHaveText("10");
});

test("says a visit was called off, and not that what was recorded is kept", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.goto(`/jobs/${JOB_ID}/profile`);
  fake.supersede = ["status"];
  await stepAction(page).click();
  await stepAction(page).click();
  const dialog = page.getByRole("dialog", { name: interrupted.cancelledOf("Rohit M.") });
  await expect(dialog).toContainText(interrupted.kept);

  // Heard of as the app next sends what it holds.
  await page.evaluate(silence);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(dialog).not.toContainText(interrupted.kept, { timeout: 15_000 });
  await expect(dialog).toContainText(interrupted.cancelledAt(null));
});

test("says what stopped a visit's work, with nothing to press that the phone could not keep", async ({ page }) => {
  await onThePlan(page);
  await queuedOnPhone(page, [
    {
      id: "0198b1c2-5d3e-7a4f-8b6c-7d8e9f0a1b2d",
      kind: "checklist",
      route: "checklist",
      body: { done: [] },
      refused: { note: "validation_failed", fields: ["done"] },
    },
  ]);
  await page.goto("/waiting");
  const work = page.getByRole("main").getByRole("listitem");
  await expect(work.getByRole("button", { name: queue.forget.open })).toBeVisible();

  await page.evaluate(silence);
  await openWithin(page, "/");
  await expect(unsavedLine(page)).toBeVisible({ timeout: 15_000 });
  await openWithin(page, "/waiting");
  await expect(work).toContainText(queue.states.failed);
  await expect(work.getByRole("alert")).toBeVisible();
  await expect(work.getByRole("button")).toHaveCount(0);
});

test("says an ask on the phone is still to upload, and not that it is saved, with no signal", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  startedThrough(fake, "before_photos", "piece", "checklist", "consumables", "after_photos");
  await page.goto(`/jobs/${JOB_ID}/sign-off`);
  await expect(stepAction(page)).toHaveText(signOff.ask);
  fake.online = false;
  await context.setOffline(true);
  await stepAction(page).click();
  const ask = page.getByRole("status").filter({ hasText: signOff.waiting });
  await expect(ask).toContainText(today.sync.offline(1));

  // Heard of as the screen next reads the card.
  await page.evaluate(silence);
  await expect(unsavedLine(page)).toBeVisible({ timeout: 25_000 });
  await expect(ask).toContainText(today.sync.sending(1));
  await expect(page.getByText(today.sync.offline(1))).toHaveCount(0);
});

/** A sheet whose answer the phone keeps: how it is reached, and the answer tapped. */
interface Asked {
  readonly type: Fake["type"];
  readonly ownPatch?: Fake["ownPatch"];
  readonly through: readonly Step[];
  readonly path: string;
  readonly title: string;
  readonly open: (page: Page) => Promise<void>;
  readonly answer: (sheet: Locator) => Promise<Locator>;
}

const sheets: readonly (readonly [string, Asked])[] = [
  [
    "Can't fit today",
    {
      type: "replacement",
      through: ["before_photos"],
      path: "/piece",
      title: steps.piece.cannotFit.title,
      open: (page) => page.getByRole("button", { name: steps.piece.cannotFit.action }).click(),
      answer: async (sheet) => {
        await sheet.getByRole("button", { name: "Hair patch damaged" }).click();
        return sheet.getByRole("button", { name: steps.piece.cannotFit.close });
      },
    },
  ],
  [
    "Can't be serviced",
    {
      type: "service",
      ownPatch: { accepted_at: "2026-11-01T06:00:00.000Z", asked_at: null, asks: 0, price: null },
      through: ["before_photos"],
      path: "/checklist",
      title: steps.cannotService.title,
      open: async (page) => {
        await page.getByRole("button", { name: steps.cannotService.action }).click();
        await page.getByRole("button", { name: steps.cannotService.take, exact: true }).click();
        await page.getByRole("button", { name: onePhoto.shutter }).click();
      },
      answer: async (sheet) => {
        const close = sheet.getByRole("button", { name: steps.cannotService.close.prepaid });
        await expect(close).toBeEnabled();
        return close;
      },
    },
  ],
  [
    "a client who declined to sign",
    {
      type: "replacement",
      through: ["before_photos", "piece", "checklist", "consumables", "after_photos"],
      path: "/sign-off",
      title: signOff.decline.title,
      open: (page) => page.getByRole("button", { name: signOff.declineOpen }).click(),
      answer: async (sheet) => {
        await sheet.getByRole("textbox", { name: signOff.decline.why }).fill("In a hurry.");
        return sheet.getByRole("button", { name: signOff.decline.record });
      },
    },
  ],
  [
    "a message to the client",
    {
      type: "replacement",
      through: [],
      path: "",
      title: job.tell.title("Rohit"),
      open: (page) => page.getByRole("button", { name: job.message("Rohit") }).click(),
      answer: (sheet) => Promise.resolve(sheet.getByRole("button", { name: job.tell.onTheWay(20) })),
    },
  ],
];

for (const [name, asked] of sheets) {
  test(`closes the sheet of ${name} where the phone did not keep it, so the line that says why can be reached`, async ({
    page,
  }) => {
    const fake = await fakeTech(page);
    fake.type = asked.type;
    fake.ownPatch = asked.ownPatch ?? null;
    fake.pieces = [ROHITS_PIECE];
    if (asked.through.length > 0) startedThrough(fake, ...asked.through);
    await page.goto(`/jobs/${JOB_ID}${asked.path}`);
    await asked.open(page);
    const sheet = page.getByRole("dialog", { name: asked.title });
    const answer = await asked.answer(sheet);
    await page.evaluate(silence);
    await answer.click();
    // It waits on the phone, not to be answered twice.
    await expect(sheet).toBeVisible();
    await expect(answer).toHaveAttribute("aria-busy", "true");
    // Nor left until it has answered: by Close, Escape, a tap around the sheet or Back.
    await expect(sheet.getByRole("button", { name: job.tell.close, exact: true })).toBeDisabled();
    const at = page.url();
    for (let press = 0; press < 2; press += 1) await page.keyboard.press("Escape");
    await page.mouse.click(60, 12);
    await page.goBack();
    await expect(sheet).toBeVisible();
    await expect(answer).toHaveAttribute("aria-busy", "true");
    expect(page.url()).toBe(at);
    await expect(sheet).toHaveCount(0, { timeout: 15_000 });
    await unsavedLine(page).getByRole("button", { name: broken.reload }).click();
    await expect(unsavedLine(page)).toHaveCount(0);
    expect(fake.writes).toEqual([]);
  });
}

test("says a way to finish the work was not kept, and leaves it unchosen", async ({ page, context }) => {
  const fake = await onThePlan(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "partial" };
  await page.goto(`/jobs/${JOB_ID}/done`);
  const finish = page.getByRole("region", { name: closeOut.finish.title });
  const call = finish.getByRole("button", { name: closeOut.finish.asks.ops_call });
  await expect(call).toBeEnabled();

  await page.evaluate(silence);
  fake.online = false;
  await context.setOffline(true);
  await call.click();
  // Not chosen twice while the phone is asked.
  await expect(call).toBeDisabled();
  await expect(finish.getByRole("status")).toHaveText(closeOut.finish.failed, { timeout: 15_000 });
  await expect(call).toHaveAttribute("aria-pressed", "false");
});

test("says a label was not checked, and not that it was saved", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "replacement";
  fake.pieces = [ROHITS_PIECE];
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/piece`);
  await page.getByRole("button", { name: steps.piece.typeCode }).click();
  await page.evaluate(silence);
  fake.online = false;
  await page.getByRole("textbox", { name: steps.piece.typedLabel }).fill("MM-STD-7193-C");
  await stepAction(page).click();
  await expect(page.getByText(steps.piece.offlineUnsaved, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(steps.piece.offline, { exact: true })).toHaveCount(0);
});

/** What a button looks like with the focus on it. */
async function lookOf(page: Page, button: Locator) {
  // By the keyboard, so its focus ring is drawn.
  await page.keyboard.press("Tab");
  await button.focus();
  return button.evaluate((element) => {
    const { height, borderRadius, fontSize, fontWeight, outlineColor, outlineStyle } = getComputedStyle(element);
    return { height, borderRadius, fontSize, fontWeight, outlineColor, outlineStyle };
  });
}

test("asks for the photograph of the door again where the phone did not keep it", async ({ page }) => {
  await fakeTech(page);
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: notHome.arrived.action }).click();
  await page.getByRole("button", { name: notHome.door.take, exact: true }).click();
  const shutter = page.getByRole("button", { name: onePhoto.shutter });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });

  await page.evaluate(silence);
  await shutter.click();
  await expect(shutter).toBeDisabled();
  await expect(page.getByText(onePhoto.missed, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(shutter).toBeEnabled();
  // The camera covers the app's own line, so it says why as well, with the way on.
  const camera = page.getByRole("dialog", { name: notHome.camera.title });
  await expect(camera.getByText(unsaved.line)).toBeVisible();
  const reload = camera.getByRole("button", { name: broken.reload });
  await expect(reload).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // On a short phone, its text larger too, the view gives up the room: the shutter and the whole frame stay in sight.
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(shutter).toBeInViewport({ ratio: 1 });
  const guide = camera.locator("video + span");
  const clearOfThePrompt = async () => {
    const [frame, prompt] = [await guide.boundingBox(), await camera.getByText(onePhoto.missed).boundingBox()];
    if (frame === null || prompt === null) throw new Error("the frame and its prompt are not drawn");
    expect(frame.y + frame.height).toBeLessThanOrEqual(prompt.y);
  };
  await expect(guide).toBeInViewport({ ratio: 1 });
  await clearOfThePrompt();
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "1.3");
  });
  await expect(shutter).toBeInViewport({ ratio: 1 });
  await expect(guide).toBeInViewport({ ratio: 1 });
  await clearOfThePrompt();
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("zoom");
  });

  // The line is the one the app's own frame draws, its button's size and focus ring included.
  const overTheCamera = await lookOf(page, reload);
  expect(overTheCamera.outlineStyle).toBe("solid");
  await camera.getByRole("button", { name: onePhoto.cancel }).click();
  expect(overTheCamera).toEqual(await lookOf(page, unsavedLine(page).getByRole("button", { name: broken.reload })));
});

test("a step's action and the camera's say they are working while a slow phone keeps the tap", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.goto(`/jobs/${JOB_ID}/profile`);
  await stepAction(page).click();
  await expect(page.getByRole("radio", { name: profile.colours["2"], exact: true })).toBeVisible();
  await holdTheStore(page, 2_000);
  await stepAction(page).click();
  await expect(stepAction(page)).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => writesTo(fake, "profile").length).toBe(1);

  startedThrough(fake);
  await page.goto(`/jobs/${JOB_ID}/before-photos`);
  const shutter = page.getByRole("button", { name: capture.take });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });
  await holdTheStore(page, 2_000);
  await shutter.click();
  await expect(shutter).toBeDisabled();
  await expect(page.getByRole("button", { name: capture.retake })).toBeEnabled({ timeout: 10_000 });
});

test("says it is signing out until the phone is cleared", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/me");
  await page.evaluate(() => {
    IDBFactory.prototype.deleteDatabase = () => new EventTarget() as unknown as IDBOpenDBRequest;
  });
  await page.getByRole("button", { name: me.signOut, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: me.signOut, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: session.signingOut })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await expect(page.getByRole("heading", { level: 1, name: signIn.title })).toBeVisible({ timeout: 15_000 });
});
