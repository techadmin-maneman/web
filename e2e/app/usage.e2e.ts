// PostHog in the client app (apps/app/src/lib/usage.ts): measured under the key Home hands out, never the client's
// number or ID; a new person once a session ends, however it ends, so the next client on the phone is never joined to
// the last; nothing at all once the client turns measurement off; and its chunks never kept for offline use. The
// actions it is told of are each checked where the e2e that drives them already reaches the outcome.

import { randomUUID } from "node:crypto";
import type { Page, Response } from "@playwright/test";
import { USAGE_SETTLE_MS } from "../../packages/web-kit/usage.ts";
import { usageChunkOf } from "../../packages/web-kit/usage-chunk.ts";
import { login, profile, profileMenu, titles } from "../../apps/app/src/content.ts";
import {
  expect,
  expectNothingPersonalSent,
  expectUsage,
  randomMobile,
  test,
  usageEvents,
  type UsageCall,
  type UsageEvent,
} from "../support.ts";
import { bookedNumber } from "./booked-numbers.ts";
import { loggedIn } from "./profile-fixtures.ts";
import { CODE, signIn } from "./signed-in.ts";

// Each waits out the page settling before PostHog starts, and its batches.
test.describe.configure({ timeout: 90_000 });

/** Longer than PostHog gathers events, or a recording, before it sends them. */
const FLUSH_MS = 4_000;

/** The key of the next Home the page is given that carries one: a client not measured is given none. */
async function nextKey(page: Page): Promise<string> {
  const keyOf = async (response: Response) => ((await response.json()) as { person_key: string | null }).person_key;
  const me = await page.waitForResponse(
    async (response) =>
      new URL(response.url()).pathname === "/api/me" && response.ok() && (await keyOf(response)) !== null,
  );
  return (await keyOf(me)) ?? "";
}

/** The identify that joined the browser to `key`, once PostHog has sent it. */
async function identified(traffic: readonly UsageCall[], key: string): Promise<UsageEvent> {
  const joined = () =>
    usageEvents(traffic).find(({ event, properties }) => event === "$identify" && properties.distinct_id === key);
  await expect.poll(joined, { timeout: 25_000 }).toBeDefined();
  const found = joined();
  if (found === undefined) throw new Error(`no identify for ${key}`);
  return found;
}

/** Signs in on the login already showing, as another client with a visit booked. */
async function nextClientSignsIn(page: Page): Promise<string> {
  const key = nextKey(page);
  await page.getByRole("textbox", { name: login.mobile.label }).fill(bookedNumber());
  await page.getByRole("button", { name: login.mobile.send }).click();
  await page.getByRole("textbox", { name: login.code.label }).fill(CODE);
  return key;
}

/** The change of the measurement switch has been kept: it takes no press while one is on its way. */
const isKept = (page: Page) =>
  expect(page.getByRole("region", { name: profile.usage.group })).toHaveAttribute("aria-busy", "false");

for (const [carrying, link] of [
  ["a number", (mobile: string) => `#mobile=${mobile}`],
  ["a sign-in", () => `#signin=${randomUUID()}.123456`],
] as const) {
  test(`opening the app from a link carrying ${carrying} sends PostHog none of it`, async ({ page, usage }) => {
    const mobile = randomMobile();
    const hash = link(mobile);
    await page.goto(`/${hash}`);
    // Taken off the address at once.
    await expect(page).not.toHaveURL(/#/);
    await expectUsage(usage, ["$pageview"]);
    await page.waitForTimeout(FLUSH_MS);
    expectNothingPersonalSent(usage, [hash.slice(1), mobile, `${mobile.slice(0, 5)} ${mobile.slice(5)}`]);
  });
}

test("a session the API ends while the app is open starts a new person, and the next client is not joined to the last", async ({
  page,
  usage,
}) => {
  const first = nextKey(page);
  await signIn(page);
  const before = await identified(usage, await first);

  // The session ran out, or was ended on another phone.
  await page.context().clearCookies();
  await page.getByRole("navigation").getByRole("link", { name: titles.photos }).click();
  await expect(page.getByText(login.mobile.ended)).toBeVisible();

  const next = await identified(usage, await nextClientSignsIn(page));
  expect(next.properties.$anon_distinct_id).not.toBe(await first);
  expect(next.properties.$anon_distinct_id).not.toBe(before.properties.$anon_distinct_id);
});

test("a session found ended when the app opens starts a new person too", async ({ page, usage }) => {
  const first = nextKey(page);
  await signIn(page);
  const before = await identified(usage, await first);

  await page.context().clearCookies();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: login.mobile.title })).toBeVisible();

  // Had PostHog kept the first client, it would join this one to them without a word: no identify at all.
  const next = await identified(usage, await nextClientSignsIn(page));
  expect(next.properties.$anon_distinct_id).not.toBe(await first);
  expect(next.properties.$anon_distinct_id).not.toBe(before.properties.$anon_distinct_id);
});

// Turned off on another phone, or in another browser on this one: the app opening here is given no key, and PostHog
// starts stopped, though this browser's PostHog last measured the client.
test("a client who turned measurement off elsewhere is not measured when the app opens", async ({ page, usage }) => {
  await page.goto("/");
  await expectUsage(usage, ["$pageview"]);
  await identified(usage, await nextClientSignsIn(page));
  // Off, then on again, in this browser: PostHog keeps that last answer here, for the next time the app opens.
  await page.getByRole("link", { name: titles.profile }).click();
  await page.getByRole("link", { name: profileMenu.privacy }).click();
  const measured = page.getByRole("switch", { name: profile.usage.name });
  await measured.click();
  await expect(measured).toHaveAttribute("aria-checked", "false");
  await isKept(page);
  const again = nextKey(page);
  await measured.click();
  await expect(measured).toHaveAttribute("aria-checked", "true");
  await isKept(page);
  // Joined to the client again before they turn it off elsewhere, not while this page is still being told its key.
  await identified(usage, await again);

  const turnedOff = await page.evaluate(async () => {
    const answer = await fetch("/api/me/usage-measurement", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ measured: false }),
    });
    return answer.status;
  });
  expect(turnedOff).toBe(200);
  const opened = await page.evaluate(() => Date.now());
  await page.goto("/");
  await expect(page.getByRole("navigation").getByRole("link", { name: titles.photos })).toBeVisible();

  // Long enough for PostHog to have started, then a tap and a scroll.
  await page.waitForTimeout(USAGE_SETTLE_MS + 3_000);
  await page.getByRole("heading", { level: 1 }).click();
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(FLUSH_MS);
  const sentSince = usageEvents(usage).filter(({ timestamp }) => Date.parse(timestamp) >= opened);
  expect(sentSince.map(({ event }) => event)).toEqual([]);
});

test("each switch in Privacy is counted, and measurement turned off stops PostHog at once", async ({ page, usage }) => {
  await loggedIn(page, "privacy");
  await page.getByRole("switch", { name: profile.purposes.whatsapp_visits }).click();
  await expect(page.getByRole("switch", { name: profile.purposes.whatsapp_visits })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expectUsage(usage, ["privacy_choice_changed"]);
  const choices = () =>
    usageEvents(usage)
      .filter(({ event }) => event === "privacy_choice_changed")
      .map(({ properties: { purpose, on } }) => ({ purpose, on }));
  expect(choices()).toEqual([{ purpose: "whatsapp_visits", on: true }]);

  // The API is slow to answer, so what follows the press comes while it is still being sent.
  await page.route("**/api/me/usage-measurement", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });
  const measured = page.getByRole("switch", { name: profile.usage.name });
  await measured.click();
  await expect(measured).toHaveAttribute("aria-checked", "false");
  const off = await page.evaluate(() => Date.now());
  // A switch turned, and the page scrolled: neither reaches PostHog.
  await page.getByRole("switch", { name: profile.purposes.whatsapp_visits }).click();
  await expect(page.getByRole("switch", { name: profile.purposes.whatsapp_visits })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(FLUSH_MS);
  const sentSince = usageEvents(usage).filter(({ timestamp }) => Date.parse(timestamp) >= off);
  expect(sentSince.map(({ event }) => event)).toEqual([]);
  // Turning it off is not counted either: what PostHog holds of the client is deleted.
  expect(choices()).toEqual([{ purpose: "whatsapp_visits", on: true }]);

  await page.getByRole("switch", { name: profile.usage.name }).click();
  await expect(page.getByRole("switch", { name: profile.usage.name })).toHaveAttribute("aria-checked", "true");
  await expect.poll(choices, { timeout: 15_000 }).toContainEqual({ purpose: "usage_measurement", on: true });
});

test.describe(() => {
  test.use({ serviceWorkers: "allow" });

  test("the service worker keeps none of PostHog’s chunks, which load from the network", async ({ page }) => {
    const loaded: string[] = [];
    page.on("response", (response) => {
      const chunk = usageChunkOf(new URL(response.url()).pathname);
      if (chunk !== null && response.ok()) loaded.push(chunk.name);
    });
    await page.goto("/");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload();
    await expect.poll(() => loaded, { timeout: 25_000 }).toContain("usage-library");
    const kept = await page.evaluate(async () => {
      const paths: string[] = [];
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys()) paths.push(new URL(request.url).pathname);
      }
      return paths;
    });
    expect(kept.filter((path) => path.startsWith("/assets/")).length).toBeGreaterThan(0);
    expect(kept.filter((path) => usageChunkOf(path) !== null)).toEqual([]);
  });
});
