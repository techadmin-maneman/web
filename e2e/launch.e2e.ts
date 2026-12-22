// F4's launch checks: the JavaScript budget on the home page, what search
// engines and shared links read, and the security headers each page is served
// with (docs/archive/feature-inventory.md, "Launch").

import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { USAGE_SETTLE_MS } from "../packages/web-kit/usage.ts";
import { usageChunkOf } from "../packages/web-kit/usage-chunk.ts";
import { LINK_CARD } from "../site/src/lib/link-card.ts";
import { expect, fakeTurnstile, test } from "./support.ts";

const JS_BUDGET_BYTES = 60 * 1024;

test.describe(() => {
  // The visitor has not declined, so PostHog loads too, once the page has settled: its chunks are left out of the page's
  // budget, and each is held to its own (packages/web-kit/usage-chunk.ts).
  test.use({ consentBarAsks: true });

  test("the home page loads under 60 KB of JavaScript, gzipped, and none of the try-on’s", async ({ page }) => {
    const scripts: { url: string; bytes: number }[] = [];
    const usage: { name: string; bytes: number; budgetBytes: number }[] = [];
    page.on("response", async (response) => {
      if (response.request().resourceType() !== "script") return;
      const bytes = gzipSync(await response.body()).length;
      const chunk = usageChunkOf(new URL(response.url()).pathname);
      if (chunk === null) scripts.push({ url: response.url(), bytes });
      else usage.push({ name: chunk.name, bytes, budgetBytes: chunk.budgetBytes });
    });
    await page.goto("/");
    // Scroll through, so every island that waits to be seen loads too.
    for (let y = 0; y < (await page.evaluate(() => document.body.scrollHeight)); y += 600) {
      await page.mouse.wheel(0, 600);
    }
    await page.waitForLoadState("networkidle");
    const total = scripts.reduce((sum, script) => sum + script.bytes, 0);
    expect(total, scripts.map((script) => `${script.url} ${String(script.bytes)}`).join("\n")).toBeLessThan(
      JS_BUDGET_BYTES,
    );
    expect(scripts.filter((script) => /TryOn|Booking|tryon|photo/.test(script.url))).toEqual([]);
    // Every session is recorded here, so all three arrive.
    await expect
      .poll(() => usage.map(({ name }) => name).sort(), { timeout: USAGE_SETTLE_MS + 10_000 })
      .toEqual(["usage-first-view", "usage-library", "usage-recorder"]);
    for (const { name, bytes, budgetBytes } of usage) expect(bytes, name).toBeLessThanOrEqual(budgetBytes);
  });
});

const ROUTES = [
  { path: "/", title: "Hair patches, fitted at home in Gurgaon — Mane Man" },
  { path: "/try", title: "Try on a hair patch with one photo — Mane Man" },
  { path: "/book", title: "Book a free home demo — Mane Man" },
  { path: "/privacy", title: "Privacy — Mane Man" },
  { path: "/terms", title: "Terms — Mane Man" },
];

for (const { path, title } of ROUTES) {
  test(`${path}: a title, a description, a canonical link and a shared-link card`, async ({ page }) => {
    await fakeTurnstile(page);
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    const canonical = `https://maneman.in${path}`;
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonical);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^.{40,}$/);
    // Kept-whole spaces are for the page alone: a search result's words are plain.
    await expect(page.locator('meta[name="description"]')).not.toHaveAttribute("content", /\u00a0/);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", canonical);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      `https://maneman.in${LINK_CARD}`,
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  });
}

test("the home page describes the business and its FAQ as structured data", async ({ page }) => {
  await page.goto("/");
  const data = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((scripts) => scripts.map((script) => JSON.parse(script.textContent) as Record<string, unknown>));
  expect(JSON.stringify(data)).not.toContain("\u00a0");
  const business = data.find((item) => item["@type"] === "LocalBusiness");
  expect(business).toMatchObject({ name: "Mane Man", url: "https://maneman.in/", telephone: "+919034572990" });
  // Customer Care's hours, every day, as the console sets them (the local build has the policy's own), and the way to
  // them on WhatsApp.
  const everyDay = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const hours = { "@type": "OpeningHoursSpecification", dayOfWeek: everyDay, opens: "09:30", closes: "19:00" };
  expect(business).toMatchObject({
    openingHoursSpecification: [hours],
    contactPoint: { contactType: "customer service", url: "https://wa.me/919034572990", hoursAvailable: hours },
  });
  // Our Google Business Profile, by the number its review link carries (src/config/reviews.ts).
  const profile = "https://www.google.com/maps?cid=8557889806003376392";
  expect(business).toMatchObject({ hasMap: profile, sameAs: [profile] });
  // The site gives no prices (ADR 0103).
  expect(business).not.toHaveProperty("priceRange");
  const faq = data.find((item) => item["@type"] === "FAQPage") as { mainEntity: { name: string }[] } | undefined;
  const questions = await page.locator("[data-section=faq] summary > span").allTextContents();
  expect(faq?.mainEntity.map((question) => question.name)).toEqual(questions.map((question) => question.trim()));
});

test("a page has one stylesheet, so nothing waits on a second to paint", async ({ request }) => {
  for (const path of ["/", "/areas/gurgaon", "/hair-patches", "/hair-patches/natural", "/try", "/book", "/privacy"]) {
    const html = await (await request.get(path)).text();
    expect(html.match(/<link rel="stylesheet"/g), path).toHaveLength(1);
  }
});

test("the 404 page is not indexed and has no canonical link", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

// The guides are built a folder down, and the sitemap once left them out.
test("the sitemap lists the pages, a folder down too, and robots.txt keeps this build out of search", async ({
  request,
}) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const path of [
    "/",
    "/try",
    "/book",
    "/privacy",
    "/terms",
    "/guides",
    "/guides/what-is-a-hair-patch",
    "/areas",
    "/areas/gurgaon",
    "/hair-patches",
    "/hair-patches/active",
  ]) {
    expect(sitemap).toContain(`<loc>https://maneman.in${path}</loc>`);
  }
  for (const path of ["/r", "/stop", "/404", "/gurgaon"])
    expect(sitemap).not.toContain(`<loc>https://maneman.in${path}</loc>`);
  expect(await (await request.get("/robots.txt")).text()).toBe("User-agent: *\nDisallow: /\n");
});

test("every page is served with the security headers, and only /try may use the camera", async ({ request }) => {
  for (const path of ["/", "/try", "/book", "/privacy"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"]).toMatch(/^default-src 'self'; script-src 'self' 'sha256-/);
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["permissions-policy"]).toMatch(path === "/try" ? /^camera=\(self\),/ : /^camera=\(\),/);
  }
});

// The tab's icon (docs/decisions/0409-the-new-logo.md): an SVG that follows a light or a dark browser, and PNGs of the
// gilt mark on navy at 16, 32 and 48 px for a browser that reads no SVG icon, with no metadata.
test("the tab icons are the mark on its own ground, and carry nothing else", async ({ page, request }) => {
  await page.goto("/");
  const icons = page.locator('link[rel="icon"]');
  await expect(icons).toHaveCount(4);
  await expect(icons.nth(3)).toHaveAttribute("type", "image/svg+xml");
  expect((await request.get((await icons.nth(3).getAttribute("href")) ?? "")).headers()["content-type"]).toMatch(
    /^image\/svg\+xml/,
  );
  for (const [index, size] of [16, 32, 48].entries()) {
    await expect(icons.nth(index)).toHaveAttribute("href", `/favicon-${String(size)}.png`);
    const response = await request.get(`/favicon-${String(size)}.png`);
    expect(response.headers()["content-type"]).toBe("image/png");
    const png = await response.body();
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(size);
    expect([...data.subarray(0, 4)]).toEqual([0x16, 0x23, 0x3a, 255]);
    expect(png.includes("c2pa")).toBe(false);
  }
});

// The company's mark as search engines have it (site/src/lib/structured-data.ts): navy, on white to its corners.
test("the mark search engines are given is served, on white", async ({ request }) => {
  const response = await request.get("/logo-512.png");
  expect(response.headers()["content-type"]).toBe("image/png");
  const { data, info } = await sharp(await response.body())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([512, 512]);
  expect([...data.subarray(0, 4)]).toEqual([253, 253, 251, 255]);
});

// The icon's own style is served under the site's policy, which refuses a page's.
for (const [scheme, ground] of [
  ["light", [253, 253, 251, 255]],
  ["dark", [22, 35, 58, 255]],
] as const) {
  test(`the tab’s SVG icon stands on its own ground in a ${scheme} browser`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    const corner = await page.locator('link[rel="icon"][type="image/svg+xml"]').evaluate(async (link) => {
      const icon = new Image();
      icon.src = (link as HTMLLinkElement).href;
      await icon.decode();
      const context = document.createElement("canvas").getContext("2d");
      context?.drawImage(icon, 0, 0, 32, 32);
      return [...(context?.getImageData(1, 1, 1, 1).data ?? [])];
    });
    expect(corner).toEqual(ground);
  });
}

test("an address carrying anything but campaign tags is tidied before any analytics tag reads it", async ({ page }) => {
  await page.goto("/?utm_source=google&mobile=9810000000&name=Test&gclid=abc");
  await expect.poll(() => new URL(page.url()).search).toBe("?utm_source=google&gclid=abc");
});
