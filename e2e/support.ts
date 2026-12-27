// Shared helpers for the browser tests, and the `test` they all use: it fails
// any test in which the page broke the site's content security policy, and
// gives every client app test the stand-in Turnstile its first screen needs.

import { NEW_TAB } from "../packages/ui/words.ts";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { LOCAL_LOGIN_CODE } from "../scripts/lib/local-stack.ts";
import sharp from "sharp";
import { gunzipSync } from "node:zlib";
import { drawnHead, HEAD_HEIGHT, HEAD_WIDTH, type Rgb } from "../test/node/drawn-head.ts";
import { contractErrors, type Surface } from "./contract.ts";
import { atAPersonsPace } from "./pace.ts";
import { startFrom } from "../packages/web-kit/clock.ts";
import { plainSpaces } from "../packages/web-kit/kept-whole.ts";
import { USAGE_SETTLE_MS } from "../packages/web-kit/usage.ts";
import { USAGE_STUB_CONFIG } from "../src/config/usage.ts";
export { randomMobile } from "./numbers.ts";
import { booking, numberCode, tryOn } from "../site/src/content/site.ts";
import { referral } from "../site/src/content/referral.ts";

export { expect };

/** The API document each project's pages are answered under. */
const SURFACES: Readonly<Record<string, Surface>> = {
  "390": "public",
  "1440": "public",
  app: "client",
  ops: "ops",
  tech: "tech",
  "tech-ios": "tech",
  "tech-live": "tech",
};

const OUTSIDE_CONTRACT = "outside-contract";
const BODY_WAIT_MS = 5_000;

/**
 * Lets the running test answer each route ("GET /api/payments 200") outside the API's contract, on purpose: a body the
 * page cannot draw, or an older API's answer.
 */
export function outsideContract(...routes: string[]): void {
  for (const route of routes) test.info().annotations.push({ type: OUTSIDE_CONTRACT, description: route });
}

/** Where the site keeps the visitor's answer to the cookie bar (site/src/lib/analytics.ts). */
const CONSENT_KEY = "mm-ad-consent";

/** The moment a console spec that sets no clock opens at: the year its fixtures' days are read in. */
const CONSOLE_STARTS = Date.parse("2026-12-25T08:00:00Z");

export const test = base.extend<{
  contentSecurityPolicy: undefined;
  appTurnstile: undefined;
  apiContract: undefined;
  consoleClock: undefined;
  /** Whether the site's pages open with the cookie bar asking. Off, a decline is kept already, so it covers nothing. */
  consentBarAsks: boolean;
  consentAnswered: undefined;
  personsPace: undefined;
  panelsGone: undefined;
  /** What the page sends PostHog, from before it opens (usageTraffic). */
  usage: UsageCall[];
}>({
  usage: async ({ page }, use) => {
    await use(usageTraffic(page));
  },
  consentBarAsks: [false, { option: true }],
  panelsGone: [
    async ({ page }, use) => {
      // A panel that closes is seen going for a moment as a copy of itself (packages/ui/overlay-leave.ts), its words on
      // the page twice: each step and each check waits for it to go, as a person does, and one that never goes fails.
      await page.addLocatorHandler(page.locator("[data-leaving]").first(), () => Promise.resolve());
      await use(undefined);
    },
    { auto: true },
  ],
  consentAnswered: [
    async ({ page, consentBarAsks }, use, testInfo) => {
      if (!consentBarAsks && SURFACES[testInfo.project.name] === "public") {
        await page.addInitScript((key) => {
          try {
            localStorage.setItem(key, "denied");
          } catch {
            // Storage refused: the bar asks.
          }
        }, CONSENT_KEY);
      }
      await use(undefined);
    },
    { auto: true },
  ],
  // Every JSON answer the page had from /api/*, a fake's or the local mm-api's, held to the committed OpenAPI
  // document (e2e/contract.ts): a fake that drifts from the API, or a route that answers what it never documented,
  // fails the test it shows in.
  apiContract: [
    async ({ page }, use, testInfo) => {
      const surface = SURFACES[testInfo.project.name];
      const answers: Promise<string[]>[] = [];
      if (surface !== undefined) {
        // Only answers that arrived whole. Even then Chromium can lose a body the page has finished with, and never
        // hand it over: one not read within BODY_WAIT_MS is let go.
        page.on("requestfinished", (request) => {
          const { pathname } = new URL(request.url());
          if (!pathname.startsWith("/api/")) return;
          const read = request.response().then(
            async (response) => {
              if (response === null) return [];
              if (!(response.headers()["content-type"] ?? "").includes("application/json")) return [];
              const body: unknown = await response.json().catch(() => undefined);
              if (body === undefined) return [];
              return contractErrors(surface, request.method(), pathname, response.status(), body);
            },
            // The page closed before its answer could be read.
            () => [],
          );
          const lost = new Promise<string[]>((resolve) =>
            setTimeout(() => {
              resolve([]);
            }, BODY_WAIT_MS),
          );
          answers.push(Promise.race([read, lost]));
        });
      }
      await use(undefined);
      const meant = testInfo.annotations
        .filter(({ type }) => type === OUTSIDE_CONTRACT)
        .map(({ description }) => `${description ?? ""}:`);
      const errors = (await Promise.all(answers))
        .flat()
        .filter((error) => !meant.some((route) => error.startsWith(route)));
      expect(errors, "the page was answered outside the API’s contract").toEqual([]);
    },
    { auto: true },
  ],
  contentSecurityPolicy: [
    async ({ page }, use) => {
      const violations: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" && message.text().includes("Content Security Policy")) {
          violations.push(message.text());
        }
      });
      await use(undefined);
      expect(violations, "the page broke the content security policy").toEqual([]);
    },
    { auto: true },
  ],
  personsPace: [
    async ({ page }, use, testInfo) => {
      if (SURFACES[testInfo.project.name] !== "public") atAPersonsPace(page);
      await use(undefined);
    },
    { auto: true },
  ],
  appTurnstile: [
    async ({ page }, use, testInfo) => {
      if (["app", "tech", "tech-live", "tech-ios"].includes(testInfo.project.name)) await fakeTurnstile(page);
      await use(undefined);
    },
    { auto: true },
  ],
  // The ops specs set the console's clock with page.clock. The console moves its clock to each answer's Date header
  // (apps/ops/src/api.ts), and the local mm-api's says today, so the console here never reads one. A spec that sets no
  // clock starts at CONSOLE_STARTS: a day says its year where it is not this one, so on the real clock what a spec
  // reads would change as the year turns. The words a spec builds with the console's own content are read then too.
  consoleClock: [
    async ({ page }, use, testInfo) => {
      const later = CONSOLE_STARTS - Date.now();
      if (testInfo.project.name === "ops") {
        startFrom(later);
        await page.addInitScript((ahead: number) => {
          const Real = Date;
          globalThis.Date = class extends Real {
            constructor(...given: [] | [number]) {
              if (given.length === 0) super(Real.now() + ahead);
              else super(...given);
            }
            static override now(): number {
              return Real.now() + ahead;
            }
          } as DateConstructor;
          const get = Reflect.get<Headers, "get">(Headers.prototype, "get");
          Headers.prototype.get = function (this: Headers, name: string) {
            return name.toLowerCase() === "date" ? null : get.call(this, name);
          };
        }, later);
      }
      await use(undefined);
      startFrom(0);
    },
    { auto: true },
  ],
});

/** Cloudflare's dummy token: the local and staging APIs accept it (docs/turnstile.md). */
export const DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

/**
 * Replaces Cloudflare's Turnstile script with one that hands out the dummy
 * token, so no test depends on reaching Cloudflare from the browser. It draws
 * what the real widget draws while no challenge shows: an empty frame and the
 * hidden token, so its box is never empty, as in production. A test calls
 * `turnstileChallenge()` in the page for the challenge Cloudflare shows when it
 * needs the visitor to act, `turnstileAnswer()` for the visitor's answer,
 * which leaves the challenge drawn, as Cloudflare does, and `turnstileHide()`
 * for a reset Cloudflare passes without asking, should it hide the widget again.
 */
export async function fakeTurnstile(page: Page): Promise<void> {
  await page.route("https://challenges.cloudflare.com/turnstile/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `(() => {
        let options;
        let widget;
        const issue = () => setTimeout(() => options.callback(${JSON.stringify(DUMMY_TOKEN)}), 20);
        window.turnstile = {
          render(container, given) {
            options = given;
            const token = document.createElement("input");
            token.type = "hidden";
            token.name = "cf-turnstile-response";
            const frame = document.createElement("div");
            widget = document.createElement("div");
            widget.append(frame, token);
            container.append(widget);
            window.turnstileChallenge = () => {
              frame.style.height = "65px";
            };
            window.turnstileAnswer = () => {
              options.callback(${JSON.stringify(DUMMY_TOKEN)});
            };
            window.turnstileHide = () => {
              frame.style.height = "";
            };
            issue();
            return "fake";
          },
          reset() { issue(); },
          remove() { widget?.remove(); },
        };
      })();`,
    }),
  );
}

/** Opens a page and waits for its islands to hydrate: Astro drops [ssr] once one has. */
export async function visit(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => document.querySelectorAll("astro-island[ssr]").length === 0);
}

/** Opens every group of the site's footer, which a phone folds and a laptop has open. */
export async function openFooterGroups(page: Page): Promise<void> {
  const folds = page.locator("footer summary").filter({ visible: true });
  for (const fold of await folds.all()) await fold.click();
}

/** A drawn head with brown hair, as a JPEG for the try-on's file input: never a photograph of anyone. */
export async function drawnHeadPhoto(hair: Rgb = [49, 37, 29]) {
  const raw = { width: HEAD_WIDTH, height: HEAD_HEIGHT, channels: 4 } as const;
  const buffer = await sharp(Buffer.from(drawnHead(hair).buffer), { raw })
    .jpeg({ quality: 95 })
    .toBuffer();
  return { name: "drawn-head.jpg", mimeType: "image/jpeg", buffer };
}

/** A 1 × 1 JPEG: too small for the API. */
export const TINY_JPEG = {
  name: "tiny.jpg",
  mimeType: "image/jpeg",
  buffer: Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
    "base64",
  ),
};

/** Walks the try-on from a chosen photograph, looked at and used, to the gate, with a look as v2 offers them. */
export async function throughToGate(page: Page): Promise<void> {
  const reach = (screen: string) => page.locator(`[data-screen="${screen}"]`).waitFor();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(await drawnHeadPhoto());
  await page.getByRole("button", { name: tryOn.upload.capture.use }).click();
  await reach("looks");
  await page.getByRole("radio", { name: /Quiff/ }).first().check();
  await page.getByRole("button", { name: booking.next }).click();
  await reach("gate");
}

/** The WhatsApp code the local API sends every number (OTP_FIXED_CODE); a mocked API takes any. */
export const NUMBER_CODE = LOCAL_LOGIN_CODE;
/** The code's ID a mocked API answers with. */
export const NUMBER_CODE_ID = "33333333-3333-4333-8333-333333333333";

/** A mocked API's WhatsApp code, which proves a number before a booking on the site or /try's gate acts on it. */
export async function mockNumberCode(page: Page): Promise<void> {
  await page.route("**/api/number-code", (route) => route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } }));
  await page.route("**/api/number-code/verify", (route) => route.fulfill({ json: { verified: true } }));
}

/** Enters the WhatsApp code sent to the number, and presses the form's button, which now confirms it. */
export async function enterNumberCode(page: Page, confirm: string): Promise<void> {
  await page.getByLabel(numberCode.label).fill(NUMBER_CODE);
  await page.getByRole("button", { name: confirm }).click();
}

/** Books the consultation on the site's form, entering the WhatsApp code it sends the number first. */
export async function bookWithCode(page: Page): Promise<void> {
  await page.getByRole("button", { name: referral.consultation.submit }).click();
  await enterNumberCode(page, referral.consultation.confirm);
}

/** Fills in the gate, which the look is sent to, and sends it, entering the WhatsApp code sent to the number. */
export async function sendFromGate(page: Page, mobile: string, name = "Test Visitor"): Promise<void> {
  await page.getByLabel(referral.form.name).fill(name);
  await page.getByLabel(referral.form.mobile).fill(mobile);
  await page.getByRole("button", { name: tryOn.gate.submit }).click();
  await enterNumberCode(page, "Confirm and send my look");
}

/** Every command the page queued for the analytics tags (GA's dataLayer), as arrays. */
export function analyticsCommands(page: Page): Promise<unknown[][]> {
  return page.evaluate(() =>
    ((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).map((entry) => Array.from(entry)),
  );
}

/** The analytics events the page sent, with their parameters. */
export async function analyticsEvents(page: Page): Promise<[string, Record<string, unknown>][]> {
  const commands = await analyticsCommands(page);
  return commands
    .filter(([command]) => command === "event")
    .map(([, name, parameters]) => [String(name), (parameters ?? {}) as Record<string, unknown>]);
}

/**
 * Fails if a name, a number or an image reference reached the analytics
 * tags, or the address any tag would read.
 */
export async function expectNoPersonalData(page: Page, personal: readonly string[]): Promise<void> {
  // An address writes a space as %20, or + in its query: read both as it was typed.
  const address = page.url();
  const typed = decodeURIComponent(address.replaceAll("+", " "));
  const sent = plainSpaces(JSON.stringify(await analyticsCommands(page)) + address + typed);
  for (const value of [...personal, "blob:", "/api/result", "/api/tryon/upload"]) {
    expect(sent, `analytics carried "${value}"`).not.toContain(value);
  }
}

/** A call a page made to PostHog through our own host (src/routes/public/usage-forward.ts), its body unzipped. */
export interface UsageCall {
  /** Under /api/usage: a batch of events (EVENT_PATHS), "/s/" of a recording, "/array/<token>/config" the settings. */
  readonly path: string;
  readonly body: string;
}

/** A batch as the library sends it: gzipped where it can, else as it is. */
function unpacked(body: Buffer | null): string {
  if (body === null) return "";
  try {
    return gunzipSync(body).toString("utf8");
  } catch {
    return body.toString("utf8");
  }
}

/** Every call the page makes to PostHog from now on, kept as it is sent; read it as the test goes. */
export function usageTraffic(page: Page): UsageCall[] {
  const calls: UsageCall[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith("/api/usage/")) return;
    calls.push({ path: pathname.slice("/api/usage".length), body: unpacked(request.postDataBuffer()) });
  });
  return calls;
}

export interface UsageEvent {
  readonly event: string;
  readonly properties: Record<string, unknown>;
  /** When it happened, by the page's clock. */
  readonly timestamp: string;
}

/** Where a page sends events: before it has read PostHog's settings, and after. */
const EVENT_PATHS: readonly string[] = ["/e/", USAGE_STUB_CONFIG.analytics.endpoint];

/** The events in the batches sent, by name, each with its properties. A batch is `{ api_key, batch: [...] }`. */
export function usageEvents(traffic: readonly UsageCall[]): UsageEvent[] {
  return traffic
    .filter((call) => EVENT_PATHS.includes(call.path))
    .flatMap((call) => (JSON.parse(call.body) as { batch: UsageEvent[] }).batch);
}

/**
 * Waits until PostHog has been sent each event named: it starts once the page has settled (packages/web-kit/usage.ts),
 * and sends what it gathered a few seconds on. The running test is given that long more.
 */
export async function expectUsage(traffic: readonly UsageCall[], names: readonly string[]): Promise<void> {
  const wait = USAGE_SETTLE_MS + 15_000;
  test.setTimeout(test.info().timeout + wait);
  await expect
    .poll(() => usageEvents(traffic).map(({ event }) => event), { timeout: wait })
    .toEqual(expect.arrayContaining([...names]));
}

/**
 * Fails if a name, a number or an address reached PostHog, in an event or a recording. A value too short to look for
 * alone, as a pincode among a recording's timestamps, is given as a pattern (digitsAlone).
 */
export function expectNothingPersonalSent(traffic: readonly UsageCall[], personal: readonly (string | RegExp)[]): void {
  // A recording holds the page as drawn, a number's groups kept whole (keptWhole): it is searched with plain spaces.
  const sent = plainSpaces(traffic.map((call) => call.body).join("\n"));
  // Where it was found, not the whole recording.
  const found = personal.flatMap((value) => {
    const at = typeof value === "string" ? sent.indexOf(value) : sent.search(value);
    return at === -1 ? [] : [`${String(value)} in …${sent.slice(Math.max(0, at - 200), at + 100)}…`];
  });
  expect(found, "PostHog was sent").toEqual([]);
}

/** The site opens with the visitor's answer to the cookie bar given as accepted, so PostHog runs and no bar covers it. */
export async function consentGranted(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    localStorage.setItem(key, "granted");
  }, CONSENT_KEY);
}

/**
 * The pointer, moved to and fro, as PostHog holds a recording until the visitor acts once it has started; under load
 * it can start after the last click.
 */
function pointerMover(page: Page): () => Promise<void> {
  let x = 20;
  return async () => {
    x = x === 20 ? 120 : 20;
    await page.mouse.move(x, 160, { steps: 3 });
  };
}

/**
 * Waits until a recording has carried `text`, drawn once the page reached it, so all before it has been sent too. The
 * pointer moves while it waits, and the running test is given that long more.
 */
export async function recordedThrough(page: Page, traffic: readonly UsageCall[], text: string): Promise<void> {
  const wait = USAGE_SETTLE_MS + 20_000;
  test.setTimeout(test.info().timeout + wait);
  const move = pointerMover(page);
  const recorded = async () => {
    await move();
    return traffic.some(({ path, body }) => path === "/s/" && body.includes(text));
  };
  await expect.poll(recorded, { timeout: wait }).toBe(true);
}

/**
 * Waits until a recording has sent more than it had: what the page drew before has gone. For pages whose every word is
 * masked, as the app's, where no text can be waited for. The pointer moves while it waits, and the running test is
 * given that long more.
 */
export async function recordedOnward(page: Page, traffic: readonly UsageCall[]): Promise<void> {
  const wait = USAGE_SETTLE_MS + 20_000;
  test.setTimeout(test.info().timeout + wait);
  const batches = () => traffic.filter(({ path }) => path === "/s/").length;
  const before = batches();
  const move = pointerMover(page);
  const moved = async () => {
    await move();
    return batches();
  };
  await expect.poll(moved, { timeout: wait }).toBeGreaterThan(before);
}

/**
 * Fails if a recording says the pointer was on `choice`, which it leaves out: the place alone would say what was
 * chosen. The pointer goes to it and to the page's top bar in turn, since the recorder notes one place in 50 ms, until
 * the bar's has been sent, so all before it has too. The running test is given that long more.
 */
export async function expectNoPointerOn(page: Page, traffic: readonly UsageCall[], choice: Locator): Promise<void> {
  const wait = USAGE_SETTLE_MS + 20_000;
  test.setTimeout(test.info().timeout + wait);
  const box = await choice.boundingBox();
  if (box === null) throw new Error("the choice is not drawn");
  const places = () =>
    traffic
      .filter(({ path }) => path === "/s/")
      .flatMap(({ body }) => [...body.matchAll(/"positions":(\[[^\]]*\])/g)])
      .flatMap(([, found]) => JSON.parse(found ?? "[]") as { x: number; y: number }[]);
  const bar = { x: 200, y: 30 };
  let onBar = false;
  const moved = async () => {
    if (onBar) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    else await page.mouse.move(bar.x, bar.y);
    onBar = !onBar;
    return places().filter(({ x, y }) => x === bar.x && y === bar.y).length;
  };
  await expect.poll(moved, { timeout: wait }).toBeGreaterThan(2);
  const on = places().filter(({ x, y }) => x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height);
  expect(on, "places on the choice").toEqual([]);
}

/**
 * A pincode, or any few digits, standing alone: never as part of a longer number, such as a timestamp, nor where they
 * begin `besides`, the page's own example that names the same digits ("122018 or Sohna Road").
 */
export function digitsAlone(digits: string, besides = ""): RegExp {
  const example = besides.startsWith(digits) ? besides.slice(digits.length).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
  return new RegExp(String.raw`(?<!\d)${digits}(?!\d)` + (example === "" ? "" : `(?!${example})`));
}

/**
 * Fails if a recording carried a picture of theirs, or the way to one: an element's source, link or background that is
 * a photograph the page holds as a blob, or one from the API.
 */
export function expectNoPictureRecorded(traffic: readonly UsageCall[]): void {
  const recorded = traffic
    .filter(({ path }) => path === "/s/")
    .map(({ body }) => body)
    .join("\n");
  const attribute = /"(?:src|srcset|href|poster|style)":"[^"]{0,200}?(?:blob:|\/api\/)[^"]{0,80}"/g;
  const pictures = [...recorded.matchAll(attribute)].map(([found]) => found);
  expect(pictures, "a recording carried").toEqual([]);
}

/** A line of words with a link that opens a new tab, as the page holds it: the link says so before the line goes on. */
export const lineWithNewTab = ({ says, link }: { readonly says: string; readonly link: string | null }): string =>
  link === null ? says : says.replace(link, `${link}\u2060, ${NEW_TAB}`);

/** A link that opens a new tab, by its words: its name, or its text as read, with whatever space its arrow stands in. */
export const newTabLink = (words: string): RegExp =>
  new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\u2060]*, ${NEW_TAB}$`);
