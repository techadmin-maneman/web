// The camera's capture, and the upload that follows it. Chromium runs with a fake
// camera, so no real one and no photograph of anyone is involved.
//
// What matters here is that the frame comes from the camera into a canvas, is
// re-encoded to about the size ADR 0039's budget assumes, goes into the app's
// own store rather than the phone's gallery, and leaves that store only when
// the API has confirmed it.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { JOB_ID } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { anglesOnPhone, closedOnPhone, heldOnPhone } from "./on-phone.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { shots } from "./steps-fixtures.ts";

const TARGET_BYTES = 250 * 1024;
/** A thumbnail, at most, as the API takes it (MAX_THUMBNAIL_BYTES, src/domain/field/tech-photos.ts). */
const THUMBNAIL_LIMIT = 64 * 1024;
const BEFORE = `/jobs/${JOB_ID}/before-photos`;

test("captures the five before angles into the app’s own store, never a file input", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);

  await expect(page.getByText(techCopy.capture.before)).toBeVisible();
  await expect(page.getByText(shots(0), { exact: true })).toBeVisible();

  // A file input is what could write to the camera roll; this screen has none.
  await expect(page.locator("input[type=file]")).toHaveCount(0);
  await expect(page.locator("[capture]")).toHaveCount(0);

  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  expect(await axeViolations(page)).toEqual([]);

  for (let angle = 1; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }

  const held = await heldOnPhone(page);
  expect(held.frames).toBe(5);
  for (const size of held.frameSizes) expect(size).toBeLessThanOrEqual(TARGET_BYTES);
  expect(Math.min(...held.frameSizes)).toBeGreaterThan(0);
  // Each frame keeps its thumbnail beside it, far smaller.
  for (const size of held.smallSizes) expect(size).toBeLessThanOrEqual(THUMBNAIL_LIMIT);
  expect(Math.min(...held.smallSizes)).toBeGreaterThan(0);

  // Once five are taken there is nothing more to capture, and the same key finishes the step.
  await expect(capture).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.capture.finish })).toBeEnabled();
});

test("a double tap on Capture keeps one frame for one angle, and moves on by one", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  // Each angle has its own guide, not Top's line for all five.
  await expect(page.getByText(techCopy.capture.guides.front)).toBeVisible();

  await capture.dblclick();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
  // Ready for the next angle: no capture is running, so a second one would have been counted by now.
  await expect(capture).toBeEnabled();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
  // One frame per angle: the API keeps one photograph for each, so a second would cost the next angle.
  expect(await anglesOnPhone(page)).toEqual(["front"]);
  await expect(page.getByText(techCopy.capture.guides.top)).toBeVisible();
});

test("takes each angle with the round shutter beside Retake, over the head-shape guide", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);
  const shutter = page.getByRole("button", { name: techCopy.capture.take });
  await expect(shutter).toBeEnabled();

  // The shutter is the one round control, in the dock at the foot.
  const key = await shutter.boundingBox();
  expect(key?.height).toBe(76);
  expect(key?.width).toBe(76);
  await expect(page.getByRole("button", { name: techCopy.capture.retake })).toBeDisabled();
  await expect(page.getByRole("button", { name: techCopy.capture.finish })).toHaveCount(0);
  // The head's outline, the hairline and the corners, drawn over the camera and not read out.
  await expect(page.locator('svg[aria-hidden="true"] path[stroke-dasharray]')).toHaveCount(1);
  // The angle to take is outlined in brass.
  await expect(page.locator('li[data-state="now"]')).toHaveText(techCopy.capture.angles.front);

  for (let angle = 1; angle <= 5; angle += 1) {
    await shutter.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  // Once the five are in, Done takes the shutter's place.
  await expect(page.getByRole("button", { name: techCopy.capture.finish })).toBeVisible();
  await expect(shutter).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

test("Retake drops the last frame from the phone", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);

  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  await capture.click();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
  expect((await heldOnPhone(page)).frames).toBe(1);

  await page.getByRole("button", { name: techCopy.capture.retake }).click();
  await expect(page.getByText(shots(0), { exact: true })).toBeVisible();
  expect((await heldOnPhone(page)).frames).toBe(0);
});

test("Undo puts a photograph taken off back, with no signal, and nothing says a screen did not load", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  await capture.click();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();

  fake.online = false;
  await page.getByRole("button", { name: techCopy.capture.retake }).click();
  const message = page.locator("[data-messages]");
  await expect(message).toContainText(techCopy.capture.removed);
  await message.getByRole("button", { name: techCopy.kit.arriving.undo }).click();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
  await expect(page.locator("li img")).toHaveCount(1);
  await expect(message).toBeEmpty();
  expect((await heldOnPhone(page)).frames).toBe(1);

  // Closed on the phone while the message stood: the photograph stays off it, and the message says why.
  await page.getByRole("button", { name: techCopy.capture.retake }).click();
  await expect(message).toContainText(techCopy.capture.removed);
  await closedOnPhone(page);
  await message.getByRole("button", { name: techCopy.kit.arriving.undo }).click();
  await expect(message).toContainText(techCopy.job.changed.title);
  expect((await heldOnPhone(page)).frames).toBe(0);
});

test("each tile shows its photograph once taken, and a tap on one takes that angle again", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  await capture.click();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
  await capture.click();
  await expect(page.getByText(shots(2), { exact: true })).toBeVisible();
  const pictures = page.locator("li img");
  await expect(pictures).toHaveCount(2);
  expect(await pictures.first().getAttribute("src")).toMatch(/^blob:/);

  // Not only the last: the front, taken first, is taken again, and is the angle Capture takes next.
  await page.getByRole("button", { name: "Take Front again" }).click();
  // The front is the shot being taken again, the second of the five.
  await expect(page.getByText(techCopy.capture.taking(2, "front"), { exact: true })).toBeVisible();
  await expect(pictures).toHaveCount(1);
  await expect(page.getByText(techCopy.capture.guides.front)).toBeVisible();
  await capture.click();
  await expect(page.getByText(shots(2), { exact: true })).toBeVisible();
  expect((await heldOnPhone(page)).frames).toBe(2);
  expect(await axeViolations(page)).toEqual([]);
});

test("uploads each frame to the link the API hands out, then lands the set", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto(BEFORE);

  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  // A tap while a frame is being kept is ignored, so each waits for the one before to be counted.
  for (let angle = 1; angle <= 5; angle += 1) {
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }

  await page.getByRole("button", { name: techCopy.capture.finish }).click();

  // One PUT per angle and one for its thumbnail, in the order the design guides them, and then the set itself.
  const angles = ["before-front", "before-top", "before-left", "before-right", "before-hair"];
  await expect.poll(() => fake.photos, { timeout: 15_000 }).toEqual(angles);
  await expect.poll(() => fake.thumbnails).toEqual(angles);
  await expect.poll(() => fake.writes.map((write) => write.path)).toContain(`/api/tech/jobs/${JOB_ID}/photos`);

  // Confirmed: the frames leave the phone, and nothing of the client's stays on it.
  await expect.poll(async () => (await heldOnPhone(page)).frames).toBe(0);
  await expect.poll(async () => (await heldOnPhone(page)).outbox).toBe(0);
});

/** The state of each track the viewfinder is showing: "live", or "ended" once the camera is let go. */
const viewfinder = (page: Page) =>
  page.evaluate(() => {
    const stream = document.querySelector("video")?.srcObject;
    return stream instanceof MediaStream ? stream.getVideoTracks().map((track) => track.readyState) : [];
  });

/** The app going to the background, or coming back, as a phone switching apps sends it. */
const shown = (page: Page, visible: boolean) =>
  page.evaluate(
    (state) => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    },
    visible ? "visible" : "hidden",
  );

test("lets go of the camera while the app is hidden, and opens it again on the way back", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  expect(await viewfinder(page)).toEqual(["live"]);

  await shown(page, false);
  await expect.poll(() => viewfinder(page)).toEqual(["ended"]);
  await expect(capture).toBeDisabled();

  await shown(page, true);
  await expect.poll(() => viewfinder(page)).toEqual(["live"]);
  await expect(capture).toBeEnabled();
  await capture.click();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
});

test("a frame the phone has no room for can be taken again, and the phone says it is full", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();

  // The phone runs out of room.
  await page.evaluate(() => {
    const put = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, "put") ?? {};
    Object.assign(window, {
      roomAgain: () => {
        Object.defineProperty(IDBObjectStore.prototype, "put", put);
      },
    });
    Object.defineProperty(IDBObjectStore.prototype, "put", {
      value: () => {
        throw new DOMException("no room", "QuotaExceededError");
      },
      configurable: true,
      writable: true,
    });
  });
  await capture.click();
  await expect(page.getByText(techCopy.capture.missed)).toBeVisible();
  // Said once, on the camera's own red bar: the line every other screen shows steps aside here.
  await expect(page.getByText(techCopy.storage.full)).toHaveCount(1);
  await expect(page.getByText(techCopy.capture.unavailableTitle)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  // Off the camera, every other screen says it at the top, once.
  await page.getByRole("button", { name: techCopy.capture.close }).click();
  await expect(page.getByRole("alert").filter({ hasText: techCopy.storage.full })).toBeVisible();
  await expect(page.getByText(techCopy.storage.full)).toHaveCount(1);
  // The visit's plan is what the cross leads to, and its photographs open the camera again.
  await page.locator('main a[href$="/before-photos"]').first().click();
  await expect(capture).toBeEnabled();
  await expect(page.getByText(techCopy.storage.full)).toHaveCount(1);

  // Room again: the same angle is taken, and the warning goes.
  await page.evaluate(() => {
    (window as unknown as { roomAgain: () => void }).roomAgain();
  });
  await capture.click();
  await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
  await expect(page.getByText(techCopy.storage.full)).toHaveCount(0);
});

test("a camera the phone refused can be asked for again", async ({ page }) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    let refusals = 1;
    devices.getUserMedia = (constraints) => {
      refusals -= 1;
      return refusals >= 0 ? Promise.reject(new DOMException("not now", "NotReadableError")) : open(constraints);
    };
  });
  await fakeTech(page);
  await page.goto(BEFORE);

  await expect(page.getByText(techCopy.capture.unavailableTitle)).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.capture.withoutPhotos })).toBeVisible();
  // With no camera there is nothing to take: no shutter and no strip of angles, as the prototype draws it.
  await expect(page.getByRole("button", { name: techCopy.capture.take })).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.capture.retakeAngle("Front") })).toHaveCount(0);
  await page.getByRole("button", { name: techCopy.capture.retry }).click();
  await expect(page.getByRole("button", { name: techCopy.capture.take })).toBeEnabled();
});

test("the frames waiting show on the waiting screen, with the design’s line about the gallery", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  await capture.click();
  await expect(page.getByText(techCopy.capture.taking(2, "top"))).toBeVisible();

  // A frame goes up only with the set it belongs to, so this one waits: its own row, as the prototype draws it.
  await page.goto("/waiting");
  await expect(page.getByText(new RegExp(` · ${techCopy.queue.phasesAfter.before}$`))).toBeVisible();
  await expect(page.getByText(techCopy.queue.taken(1, 5))).toBeVisible();
});

test("goes on without photos when the camera will not open, and the set says so for ops", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  await page.goto(BEFORE);
  await expect(page.getByText(techCopy.capture.unavailable)).toBeVisible();

  await page.getByRole("button", { name: techCopy.capture.withoutPhotos }).click();
  await expect
    .poll(() => fake.writes.find((write) => write.path === `/api/tech/jobs/${JOB_ID}/photos`)?.body)
    .toEqual({ phase: "before", unavailable: true });
});

test("asks for the angle again when a frame comes out blank, and keeps none of it", async ({ page }) => {
  await fakeTech(page);
  // A camera that gives one flat grey, as a covered lens does.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      const paint = () => {
        if (context === null) return;
        context.fillStyle = "#777";
        context.fillRect(0, 0, canvas.width, canvas.height);
      };
      paint();
      window.setInterval(paint, 100);
      return Promise.resolve(canvas.captureStream(10));
    };
  });
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  await expect(capture).toBeEnabled();
  await capture.click();

  await expect(page.getByRole("alert")).toHaveText(techCopy.capture.blank);
  await expect(page.getByText(shots(0), { exact: true })).toBeVisible();
  expect((await heldOnPhone(page)).frames).toBe(0);
});

// A camera that would not open again took the strip and Done with it, so a set already on the phone could only go as
// "without photos", which tells ops they are missing.
test("keeps the strip and Done for a set already taken when the camera will not open again", async ({ page }) => {
  await fakeTech(page);
  await page.goto(BEFORE);
  const capture = page.getByRole("button", { name: techCopy.capture.take });
  for (let angle = 1; angle <= 5; angle += 1) {
    await expect(capture).toBeEnabled({ timeout: 10_000 });
    await capture.click();
    await expect(page.getByText(shots(angle), { exact: true })).toBeVisible();
  }
  // Another app holds the camera now.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("busy", "NotReadableError"));
  });
  await page.reload();
  await expect(page.getByText(techCopy.capture.unavailableTitle)).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.capture.finish, exact: true })).toBeEnabled();
});
