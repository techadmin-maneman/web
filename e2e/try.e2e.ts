// The try-on's screens, opened directly with ?state= (docs/archive/feature-inventory.md,
// items 22–30). These make no API calls; try-flow.e2e.ts runs the flow on a
// mocked API, and try-api.e2e.ts on the local one. The look goes to WhatsApp
// only (ADR 0104): there is no processing or result screen, and the gate comes
// before the look is made.

import type { Page } from "@playwright/test";
import sharp from "sharp";
import { axeViolations } from "./a11y.ts";
import { drawnHeadPhoto, expect, fakeTurnstile, test, TINY_JPEG, visit, lineWithNewTab } from "./support.ts";
import * as siteCopy from "../site/src/content/site.ts";
import { ICON_SIZES } from "../packages/brand/icons.ts";
import { referral } from "../site/src/content/referral.ts";

test.beforeEach(async ({ page }) => {
  await fakeTurnstile(page);
});

const SCREENS = {
  upload: { label: siteCopy.tryOnTeaser.eyebrow, steps: 0 },
  looks: { label: "Step 2 of 3", steps: 2 },
  gate: { label: "Step 3 of 3", steps: 3 },
  sent: { label: "On its way to your WhatsApp", steps: 0 },
  error: { label: "Can’t read the photo", steps: 0 },
} as const;
type Screen = keyof typeof SCREENS;

async function open(page: Page, screen: Screen): Promise<void> {
  await page.goto(screen === "upload" ? "/try" : `/try?state=${screen}`);
  // Astro drops [ssr] from an island once it has hydrated.
  await page.waitForFunction(() => document.querySelectorAll("astro-island[ssr]").length === 0);
  await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", screen);
}

/** How many of the step bar's segments are reached (ADR 0265); none where the screen stands outside the steps. */
function reached(page: Page): Promise<number> {
  return page.locator('[data-screen] [data-state="done"]').count();
}

test.describe("chrome", () => {
  for (const [screen, expected] of Object.entries(SCREENS) as [Screen, (typeof SCREENS)[Screen]][]) {
    test(`${screen}: "${expected.label}" and ${String(expected.steps)} of 3 steps reached`, async ({ page }) => {
      await open(page, screen);
      await expect(page.locator("main").getByText(expected.label, { exact: true })).toBeVisible();
      await expect.poll(() => reached(page)).toBe(expected.steps);
    });
  }

  const BACK: [Screen, Screen][] = [
    ["looks", "upload"],
    ["gate", "looks"],
    ["error", "upload"],
  ];
  for (const [from, to] of BACK) {
    test(`back from ${from} goes to ${to}`, async ({ page }) => {
      await open(page, from);
      await page.getByRole("button", { name: siteCopy.tryOn.back, exact: true }).click();
      await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", to);
    });
  }

  test("back from the sent screen returns to the site", async ({ page }) => {
    await open(page, "sent");
    // The top bar's close on a phone, the flow bar's link on a laptop.
    await page.getByRole("link", { name: siteCopy.tryOn.backToSite }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/$/);
  });
});

const capture = siteCopy.tryOn.upload.capture;

/** A front camera that films a drawn frame, light and not all one shade, for a browser that has none. */
async function fakeCamera(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 800;
    const devices = {
      enumerateDevices: () => Promise.resolve([{ kind: "videoinput", deviceId: "front", groupId: "", label: "" }]),
      getUserMedia: () => {
        const context = canvas.getContext("2d");
        if (context !== null) {
          context.fillStyle = "rgb(214, 204, 188)";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.fillStyle = "rgb(200, 162, 122)";
          context.beginPath();
          context.ellipse(320, 380, 150, 200, 0, 0, Math.PI * 2);
          context.fill();
        }
        return Promise.resolve(canvas.captureStream(30));
      },
    };
    Object.defineProperty(navigator, "mediaDevices", { value: devices, configurable: true });
  });
}

/** A camera the browser will not open: refused, as when the visitor said no to it. */
async function refusedCamera(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const devices = {
      enumerateDevices: () => Promise.resolve([{ kind: "videoinput", deviceId: "front", groupId: "", label: "" }]),
      getUserMedia: () => Promise.reject(new DOMException("refused", "NotAllowedError")),
    };
    Object.defineProperty(navigator, "mediaDevices", { value: devices, configurable: true });
  });
}

async function noCamera(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const devices = { enumerateDevices: () => Promise.resolve([]) };
    Object.defineProperty(navigator, "mediaDevices", { value: devices, configurable: true });
  });
}

const cameraIn = (page: Page) => page.getByRole("dialog", { name: capture.title });

/** The screens the first step is read on: from the smallest phone, in an app's own browser, to a wide monitor. */
const SIZES = {
  phone: ["320x568", "360x560", "360x640", "375x553", "390x664", "390x844", "412x732", "430x739"],
  laptop: ["1024x768", "1280x600", "1366x657", "1440x900", "1920x1080"],
} as const;

/** How far the page runs past the screen, down and across. */
const overrun = (page: Page) =>
  page.evaluate(() => ({
    down: document.documentElement.scrollHeight - window.innerHeight,
    across: document.documentElement.scrollWidth - window.innerWidth,
  }));

// The ads' landing page: one screen under the site's header, with nothing to scroll (ADR 0371).
test.describe("the first screen", () => {
  test("fits every phone and laptop with nothing to scroll", async ({ page }, testInfo) => {
    await fakeCamera(page);
    await open(page, "upload");
    const take = page.getByRole("button", { name: siteCopy.tryOn.upload.camera });
    const choose = page.getByRole("button", { name: siteCopy.tryOn.upload.choose });
    // The camera as large as any action's icon, where it was a small button's.
    await expect(take.locator("svg")).toHaveAttribute("height", String(ICON_SIZES.sm));
    for (const size of SIZES[testInfo.project.name === "390" ? "phone" : "laptop"]) {
      const [width = 0, height = 0] = size.split("x").map(Number);
      await page.setViewportSize({ width, height });
      for (const part of [
        page.locator("header"),
        take,
        choose,
        page.getByRole("main").getByRole("link", { name: referral.form.legal.privacy }),
      ])
        await expect(part, size).toBeInViewport({ ratio: 1 });
      // A row on a short or a wide phone and on a laptop, where the before and after needs the height.
      if (height < 620 || width > 400) {
        const [first, second] = [await take.boundingBox(), await choose.boundingBox()];
        expect(second?.y, size).toBe(first?.y);
        // Of one width, where the phone has the room.
        if (width >= 360) expect(second?.width, size).toBeCloseTo(first?.width ?? 0, 0);
      }
      expect(await overrun(page), size).toEqual({ down: 0, across: 0 });
    }
  });

  test("has the home page's before and after, which the arrow keys move", async ({ page }) => {
    await open(page, "upload");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteCopy.tryOn.upload.title);
    await expect(page.getByRole("img", { name: siteCopy.teaserPair.before.alt })).toBeVisible();
    await expect(page.getByRole("img", { name: siteCopy.teaserPair.after.alt })).toBeVisible();
    const slider = page.getByRole("slider", { name: siteCopy.tryOnTeaser.sliderLabel });
    const start = await slider.inputValue();
    await slider.press("ArrowRight");
    await expect(slider).not.toHaveValue(start);
    await expect(page.locator('input[type="file"][capture="user"]')).toHaveCount(1);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("has the site's header, which the steps after it give up", async ({ page }, testInfo) => {
    // On a phone, behind its menu button.
    const signIn =
      testInfo.project.name === "390"
        ? page.locator("header").getByLabel(siteCopy.header.menu.label)
        : page.locator("header").getByRole("link", { name: siteCopy.header.signIn });
    const backToSite = page.getByRole("link", { name: siteCopy.tryOn.backToSite }).filter({ visible: true });
    await open(page, "looks");
    await expect(signIn).toBeHidden();
    await expect(backToSite).toHaveCount(1);
    // Cloudflare's box, which the first step has no room for, shows.
    await page.evaluate(() => {
      (window as unknown as { turnstileChallenge: () => void }).turnstileChallenge();
    });
    await page.getByRole("button", { name: siteCopy.tryOn.back, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(page.getByRole("img", { name: siteCopy.teaserPair.after.alt })).toBeVisible();
    await expect(signIn).toBeVisible();
    await expect(backToSite).toHaveCount(0);
    expect(await overrun(page)).toEqual({ down: 0, across: 0 });
    await page.locator("header").getByRole("link", { name: siteCopy.header.homeLabel }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  // It wakes once its photographs are drawn (site/src/pages/try.astro).
  test("answers a button pressed before it has woken, as it wakes", async ({ page }) => {
    await fakeCamera(page);
    let wake: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      wake = resolve;
    });
    await page.route("**/_astro/TryOn.*.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/try");
    const slider = page.getByRole("slider", { name: siteCopy.tryOnTeaser.sliderLabel });
    const divider = () =>
      slider.evaluate((range) => getComputedStyle(range.parentElement as Element).getPropertyValue("--at"));
    await slider.press("End");
    expect(await divider()).toBe("100%");
    await expect(slider).not.toHaveAttribute("aria-valuetext");
    const take = page.getByRole("button", { name: siteCopy.tryOn.upload.camera });
    await page.getByRole("button", { name: siteCopy.tryOn.upload.choose }).click();
    await take.click();
    await expect(page.locator("[data-first-screen] [aria-busy]")).toHaveText(siteCopy.tryOn.upload.camera);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    wake();
    await expect(cameraIn(page).locator("video")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-first-screen] [aria-busy]")).toHaveCount(0);
    await slider.press("ArrowLeft");
    expect(await divider()).toBe("99%");
    await expect(slider).toHaveAttribute("aria-valuetext", "99% before, 1% after");
  });

  test("a Take a photo pressed before it has woken, on a device with no camera, is not called blocked", async ({
    page,
  }) => {
    await noCamera(page);
    let wake: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      wake = resolve;
    });
    await page.route("**/_astro/TryOn.*.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/try");
    const take = page.getByRole("button", { name: siteCopy.tryOn.upload.camera });
    await take.click();
    wake();
    await expect(take).toHaveCount(0);
    await expect(page.getByText(siteCopy.tryOn.upload.blocked)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test.describe("with the cookie bar to answer", () => {
    test.use({ consentBarAsks: true });

    test("is left clear: the bar asks at the next step, and goes again on the way back", async ({ page }) => {
      await visit(page, "/try?state=upload");
      const bar = page.getByRole("region", { name: siteCopy.consentBar.label });
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles(await drawnHeadPhoto());
      await expect(cameraIn(page)).toBeVisible();
      await expect(bar).toBeHidden();
      await cameraIn(page).getByRole("button", { name: capture.use }).click();
      await expect(bar).toBeVisible();

      await page.getByRole("button", { name: siteCopy.tryOn.back, exact: true }).click();
      await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "upload");
      await expect(bar).toBeHidden();
      await expect.poll(() => overrun(page)).toEqual({ down: 0, across: 0 });
    });
  });
});

test.describe("upload", () => {
  // On a phone the shutter sat above the camera's view, below the fold, and the photo went on unseen.
  test("Take a photo opens the camera over the page, and the photo is looked at before it is used", async ({
    page,
  }) => {
    await fakeCamera(page);
    await open(page, "upload");
    await page.getByRole("button", { name: siteCopy.tryOn.upload.camera }).click();
    const camera = cameraIn(page);
    await expect(camera.locator("video")).toBeVisible();
    await expect(camera.getByText(capture.hint)).toBeVisible();
    const shutter = camera.getByRole("button", { name: capture.shutter });
    await expect(shutter).toBeEnabled();
    expect(await axeViolations(page)).toEqual([]);

    // On a phone the camera is the whole screen, and the shutter sits at its foot, in the middle, under a thumb.
    const screen = page.viewportSize() ?? { width: 0, height: 0 };
    if (screen.width <= 760) {
      const frame = await camera.boundingBox();
      const button = await shutter.boundingBox();
      expect([frame?.width, frame?.height]).toEqual([screen.width, screen.height]);
      expect(button?.y ?? 0).toBeGreaterThan(screen.height * 0.75);
      expect(Math.abs((button?.x ?? 0) + (button?.width ?? 0) / 2 - screen.width / 2)).toBeLessThan(2);
    }

    await shutter.click();
    await expect(camera.getByRole("img", { name: capture.still })).toBeVisible();
    await expect(camera.getByText(capture.check)).toBeVisible();
    await camera.getByRole("button", { name: capture.retake }).click();
    await expect(camera.locator("video")).toBeVisible();
    await camera.getByRole("button", { name: capture.shutter }).click();
    await camera.getByRole("button", { name: capture.use }).click();
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "looks");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a phone’s Back closes the camera and stays on the photo step", async ({ page }) => {
    await fakeCamera(page);
    await open(page, "upload");
    await page.getByRole("button", { name: siteCopy.tryOn.upload.camera }).click();
    await expect(cameraIn(page).locator("video")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "upload");
    expect(new URL(page.url()).pathname).toBe("/try");
  });

  // The photo came a moment after the camera was closed, and opened it again on the photo.
  test("closed while the photo is being made, the camera stays closed", async ({ page }) => {
    await fakeCamera(page);
    // The photo is held until the test lets it go.
    await page.addInitScript(() => {
      const make = Reflect.get(HTMLCanvasElement.prototype, "toBlob");
      HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, done, ...how) {
        window.addEventListener(
          "let-go",
          () => {
            make.call(
              this,
              (photo) => {
                done(photo);
                document.documentElement.dataset.made = "";
              },
              ...how,
            );
          },
          { once: true },
        );
      };
    });
    await open(page, "upload");
    await page.getByRole("button", { name: siteCopy.tryOn.upload.camera }).click();
    const shutter = cameraIn(page).getByRole("button", { name: capture.shutter });
    await expect(shutter).toBeEnabled();
    await shutter.click();
    await expect(shutter).toHaveAttribute("aria-busy", "true");
    await cameraIn(page).getByRole("button", { name: capture.close }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("let-go")));
    await expect(page.locator("html[data-made]")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "upload");
  });

  test("a camera the browser blocks says so, and Take a photo then asks for the phone’s own", async ({
    page,
  }, testInfo) => {
    await refusedCamera(page);
    await open(page, "upload");
    const take = page.getByRole("button", { name: siteCopy.tryOn.upload.camera });
    await take.click();
    await expect(page.getByText(siteCopy.tryOn.upload.blocked)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: siteCopy.tryOn.upload.blocked })).toBeVisible();
    await expect(take).toHaveAccessibleDescription(siteCopy.tryOn.upload.blocked);
    for (const size of SIZES[testInfo.project.name === "390" ? "phone" : "laptop"]) {
      const [width = 0, height = 0] = size.split("x").map(Number);
      await page.setViewportSize({ width, height });
      expect(await overrun(page), size).toEqual({ down: 0, across: 0 });
    }
    const chooser = page.waitForEvent("filechooser");
    await take.click();
    expect(await (await chooser).element().getAttribute("capture")).toBe("user");
  });

  test("a device with no camera is offered only the photo it has", async ({ page }) => {
    await noCamera(page);
    await open(page, "upload");
    await expect(page.getByRole("button", { name: siteCopy.tryOn.upload.choose })).toBeVisible();
    await expect(page.getByRole("button", { name: siteCopy.tryOn.upload.camera })).toHaveCount(0);
  });

  test("a chosen photo is looked at first, and goes on to the looks once used", async ({ page }) => {
    await open(page, "upload");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles(await drawnHeadPhoto());
    const camera = cameraIn(page);
    await expect(camera.getByRole("img", { name: capture.still })).toBeVisible();
    await expect(camera.getByRole("button", { name: capture.another })).toBeVisible();
    await camera.getByRole("button", { name: capture.use }).click();
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "looks");
    // Beside the step on a laptop; a phone keeps to the step (ADR 0265).
    const wide = (page.viewportSize()?.width ?? 0) > 760;
    await expect(page.getByRole("img", { name: siteCopy.tryOn.upload.previewAlt })).toBeVisible({ visible: wide });
  });

  test("a dark photo is said to be dark before it is used", async ({ page }) => {
    await open(page, "upload");
    const { buffer } = await drawnHeadPhoto();
    const dark = await sharp(buffer).linear(0.2, 0).jpeg().toBuffer();
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: "dark.jpg", mimeType: "image/jpeg", buffer: dark });
    await expect(cameraIn(page).getByRole("status")).toHaveText(capture.dark);
  });

  test("a photograph too small for the API is refused before anything is sent", async ({ page }) => {
    const calls: string[] = [];
    page.on("request", (request) => {
      // On arrival the page asks whether this browser has had its look, and whether the try-on runs; the
      // photograph never leaves.
      const arrival = ["/api/tryon/look", "/api/tryon/availability"].some((path) => request.url().endsWith(path));
      if (request.url().includes("/api/tryon/") && !arrival) calls.push(request.url());
    });
    await open(page, "upload");
    await page.locator('input[type="file"]').first().setInputFiles(TINY_JPEG);
    await cameraIn(page).getByRole("button", { name: capture.use }).click();
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "error");
    await expect(page.getByRole("heading", { name: siteCopy.tryOn.error.kinds.photo.title })).toBeVisible();
    expect(calls).toEqual([]);
  });
});

// The try-on asked for its photo on a screen of its own, five rows and a box; now one line, which using it agrees to.
test.describe("the photo's agreement", () => {
  test("is one line on the photo, linking to the try-on notice in a new tab", async ({ page }) => {
    await open(page, "upload");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles(await drawnHeadPhoto());
    const camera = cameraIn(page);
    const { photo } = siteCopy.notices;
    await expect(camera.getByText(lineWithNewTab(photo.line ?? { says: "", link: "" }))).toBeVisible();
    const notice = camera.getByRole("link", { name: photo.line?.link ?? "" });
    await expect(notice).toHaveAttribute("href", "/notices#try-on");
    await expect(notice).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("checkbox")).toHaveCount(0);
  });

  test("the gate's is one line beneath its button, linking to the same notice", async ({ page }) => {
    await open(page, "gate");
    const { gate } = siteCopy.notices;
    await expect(page.getByText(lineWithNewTab(gate.line ?? { says: "", link: "" }))).toBeVisible();
    await expect(page.getByRole("link", { name: gate.line?.link ?? "" })).toHaveAttribute("href", "/notices#try-on");
  });
});

test.describe("looks", () => {
  test("six looks; the button changes once one is picked, and goes on to the gate", async ({ page }) => {
    await open(page, "looks");
    await expect(page.getByRole("radio")).toHaveCount(6);
    // Each of the six looks shows its reference photograph's crop.
    await expect(page.getByText("Preview", { exact: true })).toHaveCount(0);
    await expect(page.locator("[data-screen] fieldset img")).toHaveCount(6);
    const next = page.getByRole("button", { name: siteCopy.tryOn.looks.choose });
    await expect(next).toHaveAttribute("aria-disabled", "true");
    await page.getByRole("radio", { name: /Quiff/ }).check();
    const onward = page.getByRole("button", { name: siteCopy.tryOn.looks.continue });
    await expect(onward).toHaveAttribute("aria-disabled", "false");
    await onward.click();
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "gate");
  });
});

test.describe("gate", () => {
  // ADR 0104: the look is sent to the number, so the gate needs it, and says so.
  test("asks where to send the look before it is made, and needs both fields", async ({ page }) => {
    await open(page, "gate");
    await expect(page.getByRole("heading", { name: siteCopy.tryOn.gate.title })).toBeVisible();
    await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toHaveAttribute("aria-required", "true");
    await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toHaveAttribute("aria-required", "true");
    await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
    await expect(page.getByText(siteCopy.tryOn.gate.nameError)).toBeVisible();
    await expect(page.getByText(siteCopy.tryOn.gate.mobileError)).toBeVisible();
    await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toBeFocused();
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "gate");
  });

  // A number starting with 5 is not a mobile, and the gate says so at the field.
  test("a gate half filled in says what is missing, focused, then sends the look", async ({ page }) => {
    await open(page, "gate");
    await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("98100");
    await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
    await expect(page.getByText(siteCopy.tryOn.gate.nameError)).toBeVisible();
    await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toBeFocused();
    await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Visitor");
    await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("5876543210");
    await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
    await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toHaveAccessibleDescription(
      siteCopy.tryOn.gate.mobileError,
    );
    await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toBeFocused();
    await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("9810000000");
    await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toHaveValue("98100 00000");
    await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "sent");
  });
});

test.describe("sent", () => {
  // ADR 0104: the look is on its way to WhatsApp, and never on the site.
  test("says the look is on its way to the number given, shows no look, and offers two ways on", async ({ page }) => {
    await open(page, "sent");
    await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.title })).toBeVisible();
    await expect(
      page.getByText("It’ll reach WhatsApp on +91 98100 00000 within minutes. We delete it after 14 days."),
    ).toBeVisible();
    await expect(page.getByText("never shown on this site", { exact: false })).toHaveCount(0);
    const screen = page.locator("[data-screen]");
    await expect(screen.getByRole("link", { name: siteCopy.tryOn.sent.book })).toHaveAttribute("href", "/book");
    await expect(screen.getByRole("link", { name: siteCopy.tryOn.sent.home }).last()).toHaveAttribute("href", "/");
    await expect(page.getByRole("img", { name: siteCopy.tryOn.sent.ready.lookAlt })).toHaveCount(0);
    await expect(page.getByRole("slider")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Download" })).toHaveCount(0);
  });

  test("tells a returning visitor their look was sent, without a number or the look", async ({ page }) => {
    await page.goto("/try?state=sent&kind=returning");
    await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.returning.title })).toBeVisible();
    await expect(page.getByText("We sent it to the WhatsApp number you gave.", { exact: false })).toBeVisible();
    await expect(page.getByText("+91", { exact: false })).toHaveCount(0);
    await expect(page.locator("[data-screen] img")).toHaveCount(0);
  });
});

test.describe("error", () => {
  test("Choose another returns to the upload; Book a consultation instead goes to /book", async ({ page }) => {
    await open(page, "error");
    await expect(page.getByRole("heading", { name: siteCopy.tryOn.error.kinds.photo.title })).toBeVisible();
    await expect(page.getByRole("link", { name: siteCopy.tryOn.error.book })).toHaveAttribute("href", "/book");
    await page.getByRole("button", { name: siteCopy.tryOn.error.another }).click();
    await expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", "upload");
  });

  const KINDS = [
    {
      kind: "renderFailed",
      frame: "The look didn’t work",
      heading: "The look didn’t work this time.",
      another: true,
    },
    {
      kind: "busy",
      frame: "The try-on is busy",
      heading: "The try-on is busy just now.",
      another: true,
    },
    {
      kind: "unavailable",
      frame: "WhatsApp",
      heading: "We can’t send to WhatsApp just now.",
      another: false,
    },
  ];
  for (const { kind, frame, heading, another } of KINDS) {
    test(`${kind} has its own labels, heading and body, and never blames the photograph`, async ({ page }) => {
      await page.goto(`/try?state=error&kind=${kind}`);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await expect(page.getByText(frame, { exact: true })).toBeVisible();
      await expect(page.getByText("photograph", { exact: false }).filter({ hasText: /Cannot/ })).toHaveCount(0);
      await expect(page.getByRole("link", { name: siteCopy.tryOn.error.book })).toBeVisible();
      await expect(page.getByRole("button", { name: siteCopy.tryOn.error.another })).toHaveCount(another ? 1 : 0);
    });
  }
});
