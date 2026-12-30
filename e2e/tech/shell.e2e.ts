// The technician app's shell (docs/decisions/0026-hosts-and-surfaces.md):
// served as the mm-tech Worker serves it, under its own policy, on the
// technician surface's host, at the width its boards are drawn at.

import { LOCAL_LOGIN_CODE } from "../../scripts/lib/local-stack.ts";
import { DUMMY_TOKEN, expect, outsideContract, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fakeTech } from "./fake-tech.ts";
import { heldOnPhone, storeOnPhone } from "./on-phone.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { signOut } from "./tabs.ts";

test("opens on the sign-in: the number first, the code once it is sent, and the way to ops", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Mane Man technician");
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  await expect(page.getByRole("textbox", { name: techCopy.signIn.mobileLabel })).toBeVisible();
  await expect(page.getByRole("textbox", { name: techCopy.signIn.codeLabel })).toHaveCount(0);
  await expect(page.getByRole("link", { name: techCopy.ops.call })).toHaveAttribute("href", /^tel:\+91/);
});

test("serves its policy: its own origin, the camera and geolocation to itself, and noindex", async ({ page }) => {
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toContain("default-src 'none'");
  expect(headers["content-security-policy"]).toContain("connect-src 'self'");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["permissions-policy"]).toContain("camera=(self)");
  expect(headers["permissions-policy"]).toContain("geolocation=(self)");
  expect(headers["permissions-policy"]).toContain("payment=()");
  expect(headers["permissions-policy"]).toContain("microphone=()");
  expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
});

test("answers any page path with the app, as a single-page app", async ({ page }) => {
  await fakeTech(page);
  const response = await page.goto("/waiting");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

// The column stopped at the design's 390 px where the client app's grows to 480 on the same phones.
test("keeps the phone apps' column on a wide screen, centred", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const box = await page.locator("#root").boundingBox();
  expect(box?.width).toBe(480);
  expect(Math.round((box?.x ?? 0) * 2 + (box?.width ?? 0))).toBe(1440);
});

test("the sign-in meets WCAG 2.2 AA", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

// Out of sight until the keyboard is on it, first on the screen: back from the title, past what stands before it.
test("lets a keyboard skip to the page's content, before anything else on the screen", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  const skip = page.getByRole("link", { name: techCopy.session.skip });
  await expect(skip).not.toBeInViewport();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("a[href]")?.focus();
  });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  const { pathname } = new URL(page.url());
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.closest("main") !== null)).toBe(true);
  // Back is not used up by it.
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe(pathname);
});

test("signs the phone out and forgets everything it held", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  const before = await page.evaluate(() => indexedDB.databases().then((each) => each.map((one) => one.name)));
  expect(before).toContain("mm-tech");

  // With nothing waiting to be sent, it asks nothing.
  await signOut(page);
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  const after = await page.evaluate(() => indexedDB.databases().then((each) => each.map((one) => one.name)));
  expect(after).not.toContain("mm-tech");
});

test("wipes the phone and signs out when the session has ended, as a revoked device’s has", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  // Ops revoke the device: the next contact with the backend is a 401.
  await page.route("**/api/tech/me", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "device_revoked", request_id: "test" } },
    }),
  );
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  const after = await page.evaluate(() => indexedDB.databases().then((each) => each.map((one) => one.name)));
  expect(after).not.toContain("mm-tech");
});

test("a phone revoked while the app is open is wiped at its next call, and shows nothing it held", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect(page.getByText("Rohit M.").first()).toBeVisible();

  // Ops revoke the phone. Nothing reloads it: the next card the technician opens asks the API.
  fake.revoked = true;
  await page.getByText("Rohit M.").first().click();

  await expect(page.getByRole("heading", { level: 1, name: techCopy.signIn.title })).toBeVisible();
  await expect(page.getByText(techCopy.session.revoked)).toBeVisible();
  await expect(page.getByText("Rohit M.")).toHaveCount(0);
  await expect(page.getByText("Gate code 4417 · visitor bay B")).toHaveCount(0);
  await expect(page.getByText(techCopy.noSignal.line)).toHaveCount(0);
  expect(await storeOnPhone(page)).toBe(false);
});

// A technician's number is one clients see, so a code is asked for with Turnstile's token, as the client app's is.
test("asks for a code with the token Turnstile gives", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  const asked = page.waitForRequest((request) => request.url().endsWith("/api/tech/auth/otp"));
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  expect((await asked).postDataJSON()).toMatchObject({ turnstile_token: DUMMY_TOKEN });
});

// A network that answers nothing leaves the button live, so a press says so, and another may be tried.
test("says there is no signal when a code asked for goes unanswered, and may be pressed again", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  fake.online = false;
  const send = page.getByRole("button", { name: techCopy.signIn.sendCode });
  await send.click();
  await expect(page.getByText(techCopy.signIn.errors.offline)).toBeVisible();
  expect(fake.codesSent).toEqual([]);
  fake.online = true;
  await send.click();
  await expect(page.getByRole("textbox", { name: techCopy.signIn.codeLabel })).toBeVisible();
});

test("once a code is sent, the number can be changed, and a new code asked for after half a minute", async ({
  page,
}) => {
  await page.clock.install();
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");

  const number = page.getByRole("textbox", { name: techCopy.signIn.mobileLabel });
  await number.fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await expect(page.getByText(techCopy.signIn.codeSent("+91 98110 00000"))).toBeVisible();
  // The line says where the code went, in place of the number's field.
  await expect(number).toHaveCount(0);

  // Not at once: WhatsApp has half a minute to deliver the first.
  await expect(page.getByText(/^Resend in 0:\d\d$/)).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.signIn.resend })).toHaveCount(0);
  await page.clock.runFor(30_000);
  await page.getByRole("button", { name: techCopy.signIn.resend }).click();
  await expect.poll(() => fake.codesSent).toEqual(["9811000000", "9811000000"]);

  // A number typed wrong is not a dead end: back to it, and the code goes to the right one.
  await page.getByRole("button", { name: techCopy.signIn.changeNumber }).click();
  await expect(number).toBeEnabled();
  await expect(number).toHaveValue("98110 00000");
  await expect(number).toBeFocused();
  await number.fill("9811000001");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await expect.poll(() => fake.codesSent.at(-1)).toBe("9811000001");
});

// The field kept the first ten digits typed, so a number pasted with +91 in front lost its last two
// (docs/archive/owner-answers-2026-09-27.md).
test("a number pasted with +91 or 0 in front becomes its own ten digits, and the code goes to them", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");

  const number = page.getByRole("textbox", { name: techCopy.signIn.mobileLabel });
  for (const pasted of ["+91 98110 00000", "091 98110 00000", "9198110 00000", "098110 00000"]) {
    await number.fill(pasted);
    await expect(number).toHaveValue("98110 00000");
  }
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await expect(page.getByText(techCopy.signIn.codeSent("+91 98110 00000"))).toBeVisible();
  expect(fake.codesSent).toEqual(["9811000000"]);
});

test("a number one digit short, or not a mobile, is marked by a press, and sends nothing", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");

  const number = page.getByRole("textbox", { name: techCopy.signIn.mobileLabel });
  const send = page.getByRole("button", { name: techCopy.signIn.sendCode });
  for (const typed of ["981100000", "5123456789"]) {
    await number.fill(typed);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await send.click();
    await expect(number).toBeFocused();
    await expect(page.getByRole("alert")).toHaveText(techCopy.signIn.mobileError);
    await expect(number).toHaveAttribute("aria-invalid", "true");
  }
  await number.fill("9811000000");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(send).toBeEnabled();
});

test("a code the API has closed takes the sign-in back to sending one, not to a dead end", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  fake.codeClosed = true;
  await page.goto("/");

  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await expect(page.getByRole("button", { name: techCopy.signIn.changeNumber })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // The sixth digit sends the code.
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);

  await expect(page.getByRole("alert")).toHaveText(techCopy.signIn.errors.code_expired);
  await expect(page.getByRole("textbox", { name: techCopy.signIn.mobileLabel })).toBeEnabled();

  fake.codeClosed = false;
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  // The sixth digit sends the code.
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
});

test("a wrong code marks its boxes and says so beneath them, until the next one is typed", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route("**/api/tech/auth/verify", async (route) => {
    await held;
    await route.fulfill({ json: { verified: false, attempts_left: 4 } });
  });
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  const code = page.getByRole("textbox", { name: techCopy.signIn.codeLabel });
  await code.fill(LOCAL_LOGIN_CODE);
  // On its way: the boxes hold what they have.
  await expect(code).not.toBeEditable();
  answer(undefined);

  await expect(page.getByRole("alert")).toHaveText(techCopy.signIn.attemptsLeft(4));
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(code).toHaveAccessibleDescription(techCopy.signIn.attemptsLeft(4));
  await expect(code).toHaveValue("");
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.type("1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(code).not.toHaveAttribute("aria-invalid", "true");
});

test("a screen that fails to draw says so and offers a reload, and the reload loses nothing", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  // A step the API refused, still on the phone for the technician to read.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("mm-tech");
      request.onsuccess = () => {
        resolve(request.result);
      };
    });
    await new Promise<void>((resolve) => {
      const transaction = db.transaction("outbox", "readwrite");
      transaction.objectStore("outbox").add({
        id: "01000000-0000-7000-8000-000000000009",
        job_id: "a0000000-0000-4000-8000-000000000001",
        kind: "checklist",
        path: "/tech/jobs/a0000000-0000-4000-8000-000000000001/checklist",
        body: {},
        queued_at: Date.now(),
        state: "refused",
        note: "invalid_request",
        fields: [],
      });
      transaction.oncomplete = () => {
        resolve();
      };
    });
    db.close();
  });

  // A release sends the day in a shape the screen cannot draw.
  outsideContract("GET /api/tech/jobs 200");
  fake.malformed = true;
  await page.reload();
  await expect(page.getByText(techCopy.broken.message)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  fake.malformed = false;
  await page.getByRole("button", { name: techCopy.broken.reload }).click();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  expect(await heldOnPhone(page)).toMatchObject({ outbox: 1 });
});

// A tap on Sign in after the sixth digit had signed in sent the spent code again, and the API refused it.
test("sends a code once: Sign in waits once the sixth digit has signed in", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  const verifies: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/tech/auth/verify")) verifies.push(request.method());
  });
  fake.slowMeMs = 3000;
  const readsWho = page.waitForRequest((request) => request.url().endsWith("/api/tech/me"));
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);
  await expect.poll(() => verifies).toEqual(["POST"]);
  // Accepted, and still busy while the app reads who signed in: it never goes off, which would grey it.
  await readsWho;
  const signIn = page.getByRole("button", { name: techCopy.signIn.submit });
  await expect(signIn).toHaveAttribute("aria-busy", "true");
  expect(await signIn.evaluate((each) => (each as HTMLButtonElement).disabled)).toBe(false);
});

test("a code too short sends nothing: its boxes are marked and take the focus, until one is typed in", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();

  const code = page.getByRole("textbox", { name: techCopy.signIn.codeLabel });
  await code.fill("12");
  await page.getByRole("button", { name: techCopy.signIn.submit }).click();
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await code.fill("123");
  await expect(code).not.toHaveAttribute("aria-invalid", "true");
});

test("with no network the sign-in says so and greys what would send, and keeps what is typed", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  const send = page.getByRole("button", { name: techCopy.signIn.sendCode });
  const mobile = page.getByRole("textbox", { name: techCopy.signIn.mobileLabel });
  await mobile.fill("9811000000");
  await context.setOffline(true);
  await expect(page.getByText(techCopy.noSignal.line)).toBeVisible();
  await expect(send).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByText(techCopy.noSignal.line)).toHaveCount(0);
  await expect(mobile).toHaveValue("98110 00000");
  await send.click();
  await expect(page.getByRole("textbox", { name: techCopy.signIn.codeLabel })).toBeFocused();
});

test("a code taken shows the action busy while the app reads who signed in", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  let answer: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/tech/me", async (route) => {
    await held;
    await route.fallback();
  });

  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);
  await expect(page.getByRole("button", { name: techCopy.signIn.submit })).toHaveAttribute("aria-busy", "true");
  answer?.();
  await expect(page.getByRole("navigation", { name: techCopy.tabs.label })).toBeVisible();
});

test("a code taken but who signed in not read, with nothing kept, goes back to the number to try again", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.signedIn = false;
  await page.goto("/");
  // The signal drops as the app asks who signed in.
  await page.route("**/api/tech/me", (route) => route.abort("internetdisconnected"));

  await page.getByRole("textbox", { name: techCopy.signIn.mobileLabel }).fill("9811000000");
  await page.getByRole("button", { name: techCopy.signIn.sendCode }).click();
  await page.getByRole("textbox", { name: techCopy.signIn.codeLabel }).fill(LOCAL_LOGIN_CODE);

  await expect(page.getByRole("alert")).toHaveText(techCopy.signIn.errors.unknown);
  await expect(page.getByRole("textbox", { name: techCopy.signIn.mobileLabel })).toBeEnabled();
  await expect(page.getByRole("button", { name: techCopy.signIn.sendCode })).toBeEnabled();
});
