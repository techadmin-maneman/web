// The try-on on a mocked API: what the page sends, in what order, and what it
// shows for each answer. try-api.e2e.ts runs the same flow on the local API.
// The look goes to WhatsApp only (ADR 0104): the number is given at the gate
// before the look is made, and the page never asks for the look itself.

import type { Page, Request } from "@playwright/test";
import sharp from "sharp";
import {
  analyticsEvents,
  consentGranted,
  drawnHeadPhoto,
  DUMMY_TOKEN,
  expect,
  expectNoPersonalData,
  expectNoPictureRecorded,
  expectNothingPersonalSent,
  fakeTurnstile,
  NUMBER_CODE,
  recordedThrough,
  sendFromGate,
  test,
  throughToGate,
  visit,
} from "./support.ts";
import * as siteCopy from "../site/src/content/site.ts";
import { PERSON_KEY } from "./book-fixtures.ts";

const JOB = "11111111-1111-4111-8111-111111111111";
const LEAD = "22222222-2222-4222-8222-222222222222";
const CODE_ID = "33333333-3333-4333-8333-333333333333";
const MOBILE = "9810000000";
/** GA4's cookie for this browser, made up: the claim names it unless the visitor declined (ADR 0362). */
const GA_COOKIE = { name: "_ga", value: "GA1.1.1234567890.1764750000" };

type Call =
  | "availability"
  | "look"
  | "uploadUrl"
  | "upload"
  | "copy"
  | "code"
  | "verify"
  | "claim"
  | "generate"
  | "status"
  | "result";
interface Answer {
  readonly status: number;
  readonly json?: unknown;
  /** The request never reaches the API, as on a dropped connection. */
  readonly abort?: boolean;
}

function callOf(request: Request): Call | null {
  const path = new URL(request.url()).pathname;
  if (path === "/api/tryon/availability") return "availability";
  if (path === "/api/tryon/look") return "look";
  if (path === "/api/tryon/upload-url") return "uploadUrl";
  if (path.startsWith("/api/tryon/upload/") && path.endsWith("/copy")) return "copy";
  if (path.startsWith("/api/tryon/upload/")) return "upload";
  if (path === "/api/number-code") return "code";
  if (path === "/api/number-code/verify") return "verify";
  if (path === "/api/tryon/claim") return "claim";
  if (path === "/api/tryon/generate") return "generate";
  if (path.startsWith("/api/tryon/status/")) return "status";
  // The look itself, which the page must never ask for.
  if (path.startsWith("/api/tryon/result/") || path.startsWith("/api/result/")) return "result";
  return null;
}

/**
 * Answers the try-on's calls: a successful run unless `answers` says otherwise.
 * A list is answered in turn, its last answer repeating. Returns every request.
 */
async function mockApi(page: Page, answers: Partial<Record<Call, Answer | Answer[]>> = {}): Promise<Request[]> {
  const later = new Date(Date.now() + 5 * 60_000).toISOString();
  const defaults: Record<Call, Answer | Answer[]> = {
    availability: { status: 200, json: { available: true } },
    look: { status: 204 },
    uploadUrl: {
      status: 201,
      json: { job_id: JOB, upload_url: `/api/tryon/upload/${JOB}?token=signed`, expires_at: later },
    },
    upload: { status: 204 },
    copy: { status: 204 },
    code: { status: 202, json: { code_id: CODE_ID } },
    verify: { status: 200, json: { verified: true } },
    claim: { status: 201, json: { lead_id: LEAD, person_key: PERSON_KEY } },
    generate: { status: 202, json: { job_id: JOB, state: "queued" } },
    status: [
      { status: 200, json: { job_id: JOB, state: "rendering" } },
      { status: 200, json: { job_id: JOB, state: "ready" } },
    ],
    result: { status: 404, json: { error: { code: "not_found", request_id: "test" } } },
  };
  const queues = new Map<Call, Answer[]>();
  for (const [call, answer] of Object.entries({ ...defaults, ...answers }) as [Call, Answer | Answer[]][]) {
    queues.set(call, Array.isArray(answer) ? [...answer] : [answer]);
  }

  const seen: Request[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const call = callOf(request);
    const queue = call === null ? undefined : queues.get(call);
    const answer = queue !== undefined && queue.length > 1 ? queue.shift() : queue?.[0];
    if (answer === undefined) {
      await route.fallback();
      return;
    }
    seen.push(request);
    if (answer.abort === true) await route.abort();
    else if (answer.json === undefined) await route.fulfill({ status: answer.status });
    else await route.fulfill({ status: answer.status, json: answer.json });
  });
  return seen;
}

const refusal = (status: number, code: string): Answer => ({
  status,
  json: { error: { code, request_id: "test" } },
});

const named = (seen: Request[], call: Call) => seen.filter((request) => callOf(request) === call);
const screenIs = (page: Page, screen: string) =>
  expect(page.locator("[data-screen]")).toHaveAttribute("data-screen", screen);

test.beforeEach(async ({ page }) => {
  await fakeTurnstile(page);
  await page.clock.install();
});

// The browser's Back, or a phone's back gesture, left /try altogether from any screen, and the photo and choices with it.
test("the browser’s Back steps back through the try-on, and leaves it only from its first screen", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await visit(page, "/try");
  await throughToGate(page);

  await page.goBack();
  await screenIs(page, "looks");
  await page.goBack();
  await screenIs(page, "upload");
  expect(new URL(page.url()).pathname).toBe("/try");
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});

test("the whole try-on: uploaded during the choices, the number given before the look is made", async ({
  page,
  baseURL,
}) => {
  // GA4's cookie is there, and the visitor declined the cookie bar: the claim leaves it out.
  await page.context().addCookies([{ ...GA_COOKIE, url: baseURL ?? "" }]);
  const seen = await mockApi(page);
  await visit(page, "/try");
  await throughToGate(page);

  // The photograph went up before the gate, with the notice and a Turnstile token. The notice says the look goes to
  // WhatsApp only, and keeps a client's try-on, so its small copy followed (ADR 0084, ADR 0104).
  await expect.poll(() => named(seen, "upload").length).toBe(1);
  expect(named(seen, "uploadUrl")[0]?.postDataJSON()).toEqual({
    photo_consent: true,
    notice_version: "photo-v9",
    turnstile_token: DUMMY_TOKEN,
  });
  expect(await named(seen, "upload")[0]?.headerValue("content-type")).toBe("image/jpeg");
  await expect.poll(() => named(seen, "copy").length).toBe(1);
  const [copy] = named(seen, "copy");
  expect(new URL(copy?.url() ?? "").pathname + new URL(copy?.url() ?? "").search).toBe(
    `/api/tryon/upload/${JOB}/copy?token=signed`,
  );
  // Nothing is made before the gate has the number.
  expect(named(seen, "generate")).toHaveLength(0);

  await sendFromGate(page, MOBILE);
  await screenIs(page, "sent");
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.title })).toBeVisible();
  await expect(page.getByText("It’ll reach WhatsApp on +91 98100 00000", { exact: false })).toBeVisible();

  // A WhatsApp code to the number first, with a fresh Turnstile token; the claim carries the code that proved it.
  expect(named(seen, "code")[0]?.postDataJSON()).toEqual({
    mobile: "9810000000",
    name: "Test Visitor",
    turnstile_token: DUMMY_TOKEN,
  });
  expect(named(seen, "verify")[0]?.postDataJSON()).toEqual({ code_id: CODE_ID, code: NUMBER_CODE });
  const [claim] = named(seen, "claim");
  expect(claim?.postDataJSON()).toEqual({
    job_id: JOB,
    name: "Test Visitor",
    mobile: "9810000000",
    number_code_id: CODE_ID,
    notice_version: "gate-v9",
    // The browser tests decline the cookie bar (e2e/support.ts), and the server is told so (ADR 0288).
    attribution: { landing_path: "/try", ad_consent: "denied" },
  });
  expect(await claim?.headerValue("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  // The look is asked for only once the claim is saved, and the claim only once the code proved the number.
  const gateCalls = seen
    .map((request) => callOf(request))
    .filter((call) => call === "code" || call === "verify" || call === "claim" || call === "generate");
  expect(gateCalls).toEqual(["code", "verify", "claim", "generate"]);
  expect(named(seen, "generate")[0]?.postDataJSON()).toEqual({
    job_id: JOB,
    preset: "quiff",
  });

  // The page watches the render until it is ready; a status that gives no look shows none.
  await page.clock.runFor(10_000);
  expect(named(seen, "result")).toHaveLength(0);
  await expect(page.getByRole("img", { name: siteCopy.tryOn.sent.ready.lookAlt })).toHaveCount(0);

  for (const request of seen) {
    expect(request.url()).not.toContain("Test");
    expect(request.url()).not.toContain("98100");
  }
  expect((await analyticsEvents(page)).map(([name]) => name)).toEqual([
    "try_on_started",
    "try_on_gate_shown",
    "try_on_claimed",
  ]);
  await expectNoPersonalData(page, ["Test Visitor", "98100", "9810000000"]);
});

// A try-on is never a lead: its steps go to GA4 alone, and the look shared is told from the server, on the GA4 visitor
// the claim names (ADR 0362).
test("with the cookie bar accepted, the claim names GA4's visitor, and no try-on step reaches the Meta Pixel", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("mm-ad-consent", "granted");
    const calls: unknown[][] = [];
    Reflect.set(window, "fbqCalls", calls);
    Reflect.set(window, "fbq", (...args: unknown[]) => calls.push(args));
  });
  await page.context().addCookies([{ ...GA_COOKIE, url: baseURL ?? "" }]);
  const seen = await mockApi(page);
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await screenIs(page, "sent");

  const claim = named(seen, "claim")[0]?.postDataJSON() as Record<string, unknown>;
  expect(claim).toMatchObject({
    notice_version: "gate-v9",
    ga_client_id: "1234567890.1764750000",
    attribution: { ad_consent: "granted" },
  });
  // The local build has no GA4 stream, so no session cookie to read.
  expect(claim).not.toHaveProperty("ga_session_id");
  expect((await analyticsEvents(page)).map(([name]) => name)).toEqual([
    "try_on_started",
    "try_on_gate_shown",
    "try_on_claimed",
  ]);
  expect(await page.evaluate(() => Reflect.get(window, "fbqCalls") as unknown)).toEqual([]);
});

test("with the cookie bar accepted, a try-on that fails tells the Meta Pixel nothing", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mm-ad-consent", "granted");
    const calls: unknown[][] = [];
    Reflect.set(window, "fbqCalls", calls);
    Reflect.set(window, "fbq", (...args: unknown[]) => calls.push(args));
  });
  await mockApi(page, {
    status: { status: 200, json: { job_id: JOB, state: "failed", failure_code: "render_failed" } },
  });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await page.clock.runFor(3_000);
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.error.kinds.renderFailed.title })).toBeVisible();
  expect((await analyticsEvents(page)).map(([name]) => name)).toContain("try_on_failed");
  expect(await page.evaluate(() => Reflect.get(window, "fbqCalls") as unknown)).toEqual([]);
});

// The look was on WhatsApp only; the page that proved the number now shows it too, once ready (ADR 0214).
test("the look, once ready, is shown beside the photograph, and still goes to WhatsApp", async ({ page }) => {
  const look = "/api/result/signed-look";
  await mockApi(page, {
    status: [
      { status: 200, json: { job_id: JOB, state: "rendering" } },
      { status: 200, json: { job_id: JOB, state: "ready", look } },
    ],
  });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await screenIs(page, "sent");
  await page.clock.runFor(10_000);

  await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.ready.title })).toBeVisible();
  await expect(page.getByRole("img", { name: siteCopy.tryOn.sent.ready.lookAlt })).toHaveAttribute("src", look);
  await expect(page.getByRole("img", { name: siteCopy.tryOn.sent.ready.photoAlt, exact: true })).toBeVisible();
  await expect(page.getByRole("slider", { name: siteCopy.tryOnTeaser.sliderLabel })).toBeVisible();
  await expect(page.getByText("It’ll reach WhatsApp on +91 98100 00000", { exact: false })).toBeVisible();
});

// The gate made a lead of any number typed, and sent its look there.
test("the gate claims nothing until the WhatsApp code sent to the number is entered right", async ({ page }) => {
  const seen = await mockApi(page, {
    verify: [
      { status: 200, json: { verified: false, attempts_left: 4 } },
      { status: 200, json: { verified: true } },
    ],
  });
  await visit(page, "/try");
  await throughToGate(page);
  await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
  const nameError = page.getByText(siteCopy.tryOn.gate.nameError);
  const errorColour = await nameError.evaluate((line) => getComputedStyle(line).color);
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Visitor");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill(MOBILE);
  await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();

  await expect(page.getByLabel(siteCopy.numberCode.label)).toBeFocused();
  await page.getByLabel(siteCopy.numberCode.label).fill("111111");
  await page.getByRole("button", { name: siteCopy.tryOn.gate.confirm }).click();
  await expect(page.getByText("That code didn’t match. 4 tries left.")).toBeVisible();
  // It looks like every other error at the gate.
  await expect(page.getByText("That code didn’t match. 4 tries left.")).toHaveCSS("color", errorColour);
  expect(named(seen, "claim")).toHaveLength(0);

  await page.getByLabel(siteCopy.numberCode.label).fill(NUMBER_CODE);
  await page.getByRole("button", { name: siteCopy.tryOn.gate.confirm }).click();
  await screenIs(page, "sent");
  expect(named(seen, "code")).toHaveLength(1);
  expect(named(seen, "claim")).toHaveLength(1);
});

test("the gate says when a number has had its codes for today, and claims nothing", async ({ page }) => {
  const seen = await mockApi(page, { code: refusal(429, "rate_limited") });
  await visit(page, "/try");
  await throughToGate(page);
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Visitor");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill(MOBILE);
  await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
  await expect(page.getByText("That’s too many codes for this number today.", { exact: false })).toBeVisible();
  await expect(page.getByLabel(siteCopy.numberCode.label)).toHaveCount(0);
  expect(named(seen, "claim")).toHaveLength(0);
});

test("a render that fails once the look is on its way shows the render’s error, and another may be tried", async ({
  page,
}) => {
  await mockApi(page, {
    status: { status: 200, json: { job_id: JOB, state: "failed", failure_code: "render_failed" } },
  });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await screenIs(page, "sent");
  await page.clock.runFor(3_000);
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.error.kinds.renderFailed.title })).toBeVisible();
  await page.getByRole("button", { name: siteCopy.tryOn.error.another }).click();
  await screenIs(page, "upload");
});

test("a face the renderer cannot read, found once the look is on its way, blames the photograph", async ({ page }) => {
  await mockApi(page, {
    status: { status: 200, json: { job_id: JOB, state: "failed", failure_code: "photo_unreadable" } },
  });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await page.clock.runFor(3_000);
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.error.kinds.photo.title })).toBeVisible();
  const failed = (await analyticsEvents(page)).find(([name]) => name === "try_on_failed");
  expect(failed?.[1]).toEqual({ failure_code: "photo_unreadable" });
});

const OWN_LOOK: Answer = { status: 200, json: { job_id: JOB, state: "ready" } };

// The visitor used to choose a photograph and agree to its use before being told they had had their look.
test("a visitor whose look is no longer kept is told on arrival that it was sent, and shown no look", async ({
  page,
}) => {
  const seen = await mockApi(page, { look: OWN_LOOK });
  await visit(page, "/try");
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.returning.title })).toBeVisible();
  await expect(page.getByRole("img", { name: siteCopy.tryOn.sent.ready.lookAlt })).toHaveCount(0);
  expect(named(seen, "uploadUrl")).toHaveLength(0);
  expect(named(seen, "result")).toHaveLength(0);
  expect((await analyticsEvents(page)).map(([name]) => name)).toEqual([]);
});

// A returning visitor was told their look had gone to WhatsApp, and shown nothing of it.
test("a visitor back while their look is kept is shown it on arrival", async ({ page }) => {
  const look = "/api/result/signed-look";
  const seen = await mockApi(page, { look: { status: 200, json: { job_id: JOB, state: "ready", look } } });
  await visit(page, "/try");
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.ready.title })).toBeVisible();
  await expect(page.getByRole("img", { name: siteCopy.tryOn.sent.ready.lookAlt })).toHaveAttribute("src", look);
  await expect(page.getByText("We sent it to the WhatsApp number you gave.", { exact: false })).toBeVisible();
  expect(named(seen, "uploadUrl")).toHaveLength(0);
});

// The look made after the page opened, in another tab: the upload is refused, and the visitor told it was sent.
test("a visitor whose upload is refused for having had their look is told it was sent", async ({ page }) => {
  await mockApi(page, { uploadUrl: refusal(403, "look_limit_reached") });
  await visit(page, "/try");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(await drawnHeadPhoto());
  await page.getByRole("button", { name: siteCopy.tryOn.upload.capture.use }).click();
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.returning.title })).toBeVisible();
  expect((await analyticsEvents(page)).map(([name]) => name)).not.toContain("try_on_failed");
});

// One look per number every thirty days, held at the gate.
test("a number that had its look in the last thirty days is told at the gate that it was sent", async ({ page }) => {
  const seen = await mockApi(page, { claim: refusal(403, "look_limit_reached") });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.returning.title })).toBeVisible();
  expect(named(seen, "generate")).toHaveLength(0);
});

// ADR 0104: the look goes to WhatsApp only, so while WhatsApp cannot send it the try-on does not run.
test("while WhatsApp cannot send a look, the visitor is told on arrival, and nothing is uploaded", async ({ page }) => {
  const seen = await mockApi(page, { availability: { status: 200, json: { available: false } } });
  await visit(page, "/try");
  await expect(page.getByRole("heading", { name: siteCopy.tryOn.error.kinds.unavailable.title })).toBeVisible();
  await expect(page.getByRole("button", { name: siteCopy.tryOn.error.another })).toHaveCount(0);
  await expect(page.getByRole("link", { name: siteCopy.tryOn.error.book })).toHaveAttribute("href", "/book");
  expect(named(seen, "uploadUrl")).toHaveLength(0);
});

// A refused upload shows as soon as it happens, while the visitor is still choosing.
for (const [name, answers, heading] of [
  ["a full day’s uploads", { uploadUrl: refusal(503, "busy") }, "The try-on is busy just now."],
  ["a failed Turnstile check", { uploadUrl: refusal(403, "turnstile_failed") }, "The try-on is busy just now."],
  ["a refused file", { upload: refusal(422, "photo_invalid_file") }, "We can’t use this photo."],
  [
    "WhatsApp switched off since the page opened",
    { uploadUrl: refusal(503, "whatsapp_unavailable") },
    "We can’t send to WhatsApp just now.",
  ],
] as const) {
  test(`the upload: ${name} shows "${heading}"`, async ({ page }) => {
    await mockApi(page, answers);
    await visit(page, "/try");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles(await drawnHeadPhoto());
    await page.getByRole("button", { name: siteCopy.tryOn.upload.capture.use }).click();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  });
}

for (const [name, answers, heading] of [
  ["the hourly render limit", { generate: refusal(429, "rate_limited") }, "The try-on is busy just now."],
  ["today’s render ceiling", { generate: refusal(503, "busy") }, "The try-on is busy just now."],
  [
    "WhatsApp switched off at the gate",
    { claim: refusal(503, "whatsapp_unavailable") },
    "We can’t send to WhatsApp just now.",
  ],
] as const) {
  test(`the gate: ${name} shows "${heading}"`, async ({ page }) => {
    await mockApi(page, answers);
    await visit(page, "/try");
    await throughToGate(page);
    await sendFromGate(page, MOBILE);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    const failed = (await analyticsEvents(page)).find(([name]) => name === "try_on_failed");
    expect(failed?.[1]).toEqual({ failure_code: expect.any(String) as unknown });
  });
}

test("the gate says when a number is out of tries for today, and makes none", async ({ page }) => {
  const seen = await mockApi(page, { claim: refusal(429, "rate_limited") });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await expect(page.getByText(siteCopy.tryOn.gate.errors.rateLimited)).toBeVisible();
  await screenIs(page, "gate");
  expect(named(seen, "generate")).toHaveLength(0);
});

test("the gate says when the try-on is already another number’s", async ({ page }) => {
  await mockApi(page, {
    claim: refusal(409, "job_not_claimable"),
    status: { status: 200, json: { job_id: JOB, state: "queued" } },
  });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await expect(page.getByText(siteCopy.tryOn.gate.errors.taken)).toBeVisible();
  await screenIs(page, "gate");
});

// A refusal naming the number was said as "That did not go through", with nothing marked.
test("the gate marks the field a claim’s refusal names, and focuses it", async ({ page }) => {
  const refused = { error: { code: "invalid_request", request_id: "test", fields: ["mobile"] } };
  await mockApi(page, { claim: { status: 400, json: refused } });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);

  const mobile = page.getByLabel(siteCopy.tryOn.gate.mobile);
  await expect(mobile).toHaveAttribute("aria-invalid", "true");
  await expect(mobile).toHaveAccessibleDescription(siteCopy.tryOn.gate.mobileError);
  await expect(mobile).toBeFocused();
  await expect(page.getByText(/did not go through/)).toHaveCount(0);
  await screenIs(page, "gate");
});

// Pressing again after the answer was lost is the same claim, so it carries the same key.
test("the gate pressed again after a lost answer sends the same request key", async ({ page }) => {
  const seen = await mockApi(page, {
    claim: [refusal(500, "internal_error"), { status: 201, json: { lead_id: LEAD, person_key: PERSON_KEY } }],
  });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await expect(page.getByText(siteCopy.tryOn.gate.errors.other)).toBeVisible();
  await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
  await screenIs(page, "sent");
  const keys = await Promise.all(named(seen, "claim").map((claim) => claim.headerValue("idempotency-key")));
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

// The claim is saved and the render's answer lost: pressing again replays the claim and asks for the render again.
test("a render request lost after the claim is asked again, with the same claim", async ({ page }) => {
  const seen = await mockApi(page, {
    generate: [
      { status: 0, abort: true },
      { status: 202, json: { job_id: JOB, state: "queued" } },
    ],
  });
  await visit(page, "/try");
  await throughToGate(page);
  await sendFromGate(page, MOBILE);
  await expect(page.getByText(siteCopy.tryOn.gate.errors.other)).toBeVisible();
  await page.getByRole("button", { name: siteCopy.tryOn.gate.submit }).click();
  await screenIs(page, "sent");
  const keys = await Promise.all(named(seen, "claim").map((claim) => claim.headerValue("idempotency-key")));
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  expect(named(seen, "generate")).toHaveLength(2);
  // The claim answered again is the same claim: counted once.
  const claims = (await analyticsEvents(page)).filter(([name]) => name === "try_on_claimed");
  expect(claims).toHaveLength(1);
});

// Nothing is made before the gate, so going back from it may change the look.
test("Back from the gate offers every look again, and nothing has been made", async ({ page }) => {
  const seen = await mockApi(page);
  await visit(page, "/try");
  await throughToGate(page);
  await page.getByRole("button", { name: siteCopy.tryOn.back, exact: true }).click();

  await screenIs(page, "looks");
  await expect(page.getByRole("radio", { name: /^Quiff/ })).toBeChecked();
  await page.getByRole("radio", { name: /^Side part/ }).check();
  await expect(page.getByRole("radio", { name: /^Side part/ })).toBeChecked();
  await page.getByRole("button", { name: siteCopy.tryOn.looks.continue }).click();
  await screenIs(page, "gate");
  expect(named(seen, "generate")).toHaveLength(0);
});

// The agreement is to one photograph's use: a second photograph used agrees to it afresh, and goes up on its own.
test("a new photograph used is a new agreement, and goes up afresh", async ({ page }) => {
  const seen = await mockApi(page);
  await visit(page, "/try");
  const reach = (screen: string) => page.locator(`[data-screen="${screen}"]`).waitFor();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(await drawnHeadPhoto());
  await page.getByRole("button", { name: siteCopy.tryOn.upload.capture.use }).click();
  await reach("looks");
  await expect.poll(() => named(seen, "uploadUrl").length).toBe(1);
  await page.getByRole("button", { name: siteCopy.tryOn.back, exact: true }).click();
  await reach("upload");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(await drawnHeadPhoto([90, 70, 50]));
  await page.getByRole("button", { name: siteCopy.tryOn.upload.capture.use }).click();
  await reach("looks");
  await expect.poll(() => named(seen, "uploadUrl").length).toBe(2);
});

// REQ-S4-05: the photograph is fitted within 4090 px, kept under 5 MB and stripped of its EXIF, the location
// included, before it leaves the browser.
test("a large photograph with a location in it is uploaded smaller and without it", async ({ page }) => {
  // Re-encoding a photograph this size in the browser is slow on the CI runner.
  test.setTimeout(120_000);
  const seen = await mockApi(page);
  // Wider than 4090 px, and noise, so the JPEG is heavy enough that the page may have to shrink it below 5 MB too.
  const noise = { type: "gaussian", mean: 128, sigma: 60 } as const;
  const large = await sharp({
    create: { width: 4400, height: 2200, channels: 3, background: "#808080", noise },
  })
    .jpeg({ quality: 98 })
    .withExif({
      IFD0: { Make: "TestCamera" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "28/1 28/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "77/1 1/1 0/1" },
    })
    .toBuffer();
  expect((await sharp(large).metadata()).exif).toBeDefined();

  await visit(page, "/try");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name: "big.jpg", mimeType: "image/jpeg", buffer: large });
  await page.getByRole("button", { name: siteCopy.tryOn.upload.capture.use }).click();
  await page.locator('[data-screen="looks"]').waitFor({ timeout: 30_000 });
  await expect.poll(() => named(seen, "upload").length, { timeout: 90_000 }).toBe(1);

  const sent = named(seen, "upload")[0]?.postDataBuffer() ?? Buffer.alloc(0);
  const meta = await sharp(sent).metadata();
  expect(meta.format).toBe("jpeg");
  expect(Math.max(meta.width, meta.height)).toBeLessThanOrEqual(4090);
  expect(sent.length).toBeLessThanOrEqual(5 * 1024 * 1024);
  expect(meta.exif).toBeUndefined();
  expect(sent.includes("TestCamera")).toBe(false);

  // Its small copy, which a client keeps as their before photo: a JPEG the API keeps, with no EXIF either (ADR 0084).
  await expect.poll(() => named(seen, "copy").length, { timeout: 90_000 }).toBe(1);
  const copy = named(seen, "copy")[0]?.postDataBuffer() ?? Buffer.alloc(0);
  const copyMeta = await sharp(copy).metadata();
  expect(copyMeta.format).toBe("jpeg");
  expect(Math.max(copyMeta.width, copyMeta.height)).toBeLessThanOrEqual(1600);
  expect(copy.length).toBeLessThanOrEqual(250 * 1024);
  expect(copyMeta.exif).toBeUndefined();
});

// PostHog records the try-on for a visitor who accepted the cookie bar: never the photograph or the look, nor what was
// given at the gate. The page's clock runs on as it would (page.clock.install), so PostHog starts once the page settles.
test.describe(() => {
  test.use({ consentBarAsks: true });

  test("the try-on is recorded with neither the photograph nor the look, nor the name and number given", async ({
    page,
    usage,
  }) => {
    await consentGranted(page);
    await mockApi(page, {
      status: [
        { status: 200, json: { job_id: JOB, state: "rendering" } },
        { status: 200, json: { job_id: JOB, state: "ready", look: "/api/result/signed-look" } },
      ],
    });
    await visit(page, "/try");
    await throughToGate(page);
    await sendFromGate(page, MOBILE, "Ravi Testname");
    await expect(page.getByRole("heading", { name: siteCopy.tryOn.sent.ready.title })).toBeVisible({ timeout: 20_000 });

    await recordedThrough(page, usage, siteCopy.tryOn.sent.ready.title);
    expectNothingPersonalSent(usage, ["Ravi Testname", MOBILE, "98100 00000"]);
    expectNoPictureRecorded(usage);
  });
});
