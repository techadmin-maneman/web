// A lead from a campaign's landing, on staging as a visitor leaves it (ADR 0288; docs/tracking.md): /book's Book
// pressed once, the number proved with staging's code for a test record and the pincode one staging serves (ADR 0362),
// and what each side recorded of it under one event ID. GA4 is told `generate_lead` with the event ID, after
// the hashed number for Google's enhanced conversions; the Pixel `Lead` with the same eventID (staging loads no Pixel,
// so a recorder stands where it would be and is handed what it would be); and mm-api keeps the lead's `lead_submit`
// conversion under that ID, the lead and its touch carrying every campaign tag and click ID the landing had, and its touch
// Meta's cookies as the browser held them when /book was sent, though the Pixel set them after the page was read. The lead is a test record ("Staging
// test …"), so nothing is sent to its made-up number and its conversion is never sent on.

import { execFile } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import type { Page } from "@playwright/test";
import { referral } from "../../site/src/content/referral.ts";
import * as siteCopy from "../../site/src/content/site.ts";
import { AGREE_TERMS } from "../book-fixtures.ts";
import { expect, fakeTurnstile, test } from "../support.ts";

const run = promisify(execFile);
const WRANGLER = resolve("node_modules/wrangler/bin/wrangler.js");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A pincode staging serves (scripts/staging/staging-lead.ts). */
const SERVED_PINCODE = "122018";

/** Rows of a read of staging's database; `eventId` is checked as a UUID before it is put in the query. */
async function stagingRows(sql: string): Promise<Record<string, unknown>[]> {
  const { stdout } = await run(
    process.execPath,
    [WRANGLER, "d1", "execute", "maneman-staging", "--env", "staging", "--remote", "--json", "--command", sql],
    { maxBuffer: 10_000_000 },
  );
  const answer = JSON.parse(stdout) as { results: Record<string, unknown>[] }[];
  return answer[0]?.results ?? [];
}

/** Sends the Access service token with every request to maneman.in's hosts, and to no other. */
async function throughAccess(page: Page): Promise<void> {
  const access = {
    "CF-Access-Client-Id": process.env.CF_ACCESS_CLIENT_ID ?? "",
    "CF-Access-Client-Secret": process.env.CF_ACCESS_CLIENT_SECRET ?? "",
  };
  await page.route(/^https:\/\/([a-z0-9-]+\.)?maneman\.in\//, (route) =>
    route.continue({ headers: { ...route.request().headers(), ...access } }),
  );
}

/** What the page handed gtag and the Pixel, read from gtag's queue and the recorder standing for the Pixel. */
async function handed(page: Page) {
  return page.evaluate(() => {
    const queue = (window as unknown as { dataLayer?: unknown[] }).dataLayer ?? [];
    const calls = (window as unknown as { pixelCalls?: unknown[][] }).pixelCalls ?? [];
    // gtag() queues its arguments; gtag.js queues objects of its own beside them.
    const gtag = queue
      .filter((each): each is ArrayLike<unknown> => typeof each === "object" && each !== null && "length" in each)
      .map((each) => JSON.parse(JSON.stringify(Array.from(each))) as unknown[]);
    return { gtag, pixel: calls };
  });
}

test("a campaign's lead reaches GA4, the Pixel and the server under one event ID", async ({ page, context }) => {
  const mobile = `98100${String(randomInt(0, 100_000)).padStart(5, "0")}`;
  const name = "Staging test lead proof";
  const gclid = `TEST-${String(Date.now())}`;
  const tags = {
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "gurgaon-lead-proof",
    utm_content: "hero-a",
    utm_term: "hair system gurgaon",
    gclid,
    gbraid: `GB-${gclid}`,
    wbraid: `WB-${gclid}`,
    fbclid: "IwAR_proof",
  };
  const hash = createHash("sha256").update(`+91${mobile}`).digest("hex");

  await throughAccess(page);
  await fakeTurnstile(page);
  await page.addInitScript(() => {
    const calls: unknown[][] = [];
    Object.assign(window, { pixelCalls: calls, fbq: (...args: unknown[]) => calls.push(args) });
  });

  await page.goto(`/book?${new URLSearchParams(tags).toString()}`);
  await page.waitForFunction(() => document.querySelectorAll("astro-island[ssr]").length === 0);
  // Meta's cookies as the Pixel would set them, once the page has been read.
  const pixelCookies = {
    fbp: `fb.1.${String(Date.now())}.${String(randomInt(1e8, 1e9))}`,
    fbc: `fb.1.${String(Date.now())}.IwAR_proof`,
  };
  await context.addCookies([
    { name: "_fbp", value: pixelCookies.fbp, domain: "staging.maneman.in", path: "/" },
    { name: "_fbc", value: pixelCookies.fbc, domain: "staging.maneman.in", path: "/" },
  ]);

  await page.getByLabel(siteCopy.tryOn.gate.name).fill(name);
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill(mobile);
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await page.getByLabel(siteCopy.numberCode.label).fill(process.env.STAGING_TEST_RECORD_CODE ?? "");
  await page.getByRole("button", { name: siteCopy.booking.confirmNumber }).click();
  await page.getByLabel(referral.pincode.label).fill(SERVED_PINCODE);
  await page.getByRole("button", { name: referral.pincode.check }).click();
  // Nothing is told the ads until Book.
  expect((await handed(page)).pixel).toEqual([]);
  const hit = page.waitForRequest((request) => {
    const url = request.url();
    return url.includes("/g/collect") && `${url}\n${request.postData() ?? ""}`.includes("en=generate_lead");
  });
  await page.getByRole("button", { name: siteCopy.booking.start }).click();
  await expect.poll(async () => (await handed(page)).pixel.length).toBe(1);

  const { gtag, pixel } = await handed(page);
  const leads = gtag.filter((call) => call[0] === "event" && call[1] === "generate_lead");
  expect(leads).toHaveLength(1);
  const eventId = (leads[0]?.[2] as { event_id?: string } | undefined)?.event_id ?? "";
  expect(eventId).toMatch(UUID);
  expect(gtag).toContainEqual(["set", "user_data", { sha256_phone_number: hash }]);
  expect(pixel).toEqual([["track", "Lead", {}, { eventID: eventId }]]);
  // GA4's own hit for it left the browser.
  await hit;

  const rows = await stagingRows(
    `SELECT l.id AS lead_id, l.created_at AS lead_at, c.created_at AS conversion_at, c.event, c.meta_state,
            c.meta_error, c.google_state, c.google_error, c.source_url, l.utm_source AS lead_utm_source,
            l.utm_campaign AS lead_utm_campaign, l.gclid AS lead_gclid, l.fbclid AS lead_fbclid, t.utm_source,
            t.utm_medium, t.utm_campaign, t.utm_content, t.utm_term, t.gclid, t.gbraid, t.wbraid, t.fbclid, t.fbp,
            t.fbc, p.test_record
     FROM conversions c JOIN leads l ON l.id = c.subject_id JOIN touches t ON t.id = l.touch_id
     JOIN people p ON p.id = c.person_id WHERE c.event_id = '${eventId}'`,
  );
  console.log(`lead ${eventId}: ${JSON.stringify({ ...rows[0], fbp: "…", fbc: "…" })}`);
  expect(rows).toEqual([
    expect.objectContaining({
      event: "lead_submit",
      // A test record's conversion is kept and never sent; a lead reaches Google from GA4, never from the server.
      meta_state: "skipped",
      meta_error: "test_record",
      google_state: "skipped",
      google_error: "browser_only",
      ...tags,
      lead_utm_source: "google",
      lead_utm_campaign: "gurgaon-lead-proof",
      lead_gclid: gclid,
      lead_fbclid: "IwAR_proof",
      fbp: pixelCookies.fbp,
      fbc: pixelCookies.fbc,
      test_record: 1,
    }),
  ]);
});
