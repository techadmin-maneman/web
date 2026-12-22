// What the build writes beside the pages: the security headers, robots.txt
// and the sitemap, and the one stylesheet it gives each page (site/src/lib/static-files.ts).

import { describe, expect, it } from "vitest";
import { SCRIPT_ORIGINS } from "../../../packages/web-kit/script-origins.ts";
import { guides } from "../../../site/src/content/guides.ts";
import { legalPages } from "../../../site/src/content/site.ts";
import type { AnalyticsIds } from "../../../site/src/lib/analytics-ids.ts";
import { pageDates } from "../../../site/src/lib/page-dates.ts";
import {
  contentSecurityPolicy,
  cspHash,
  HEADER_LINE_LIMIT,
  headersFile,
  inlineCode,
  linkedStylesheets,
  llmsFile,
  pagePath,
  robotsFile,
  securityTxt,
  sitemapFile,
  withOneStylesheet,
} from "../../../site/src/lib/static-files.ts";

const NO_TAGS: AnalyticsIds = { ga4: null, googleAds: null, metaPixel: null };
const EVERY_TAG: AnalyticsIds = {
  ga4: "G-TEST000000",
  googleAds: { id: "AW-000000000", bookingLabel: "booking" },
  metaPixel: "000000000000000",
};

const PAGE = `<html><head>
<script>if (location.hash === "#book") location.replace("/book");</script>
<script type="module" src="/_astro/a.js"></script>
<script type="application/ld+json">{"@type":"FAQPage"}</script>
<style>astro-island{display:contents}</style>
</head></html>`;

describe("the content security policy", () => {
  it("allows the page’s inline scripts and styles by hash, and never JSON-LD or external files", () => {
    const inline = inlineCode(PAGE);
    expect(inline.scripts).toEqual(['if (location.hash === "#book") location.replace("/book");']);
    expect(inline.styles).toEqual(["astro-island{display:contents}"]);
    const policy = contentSecurityPolicy(inline, NO_TAGS);
    expect(policy).toContain(`script-src 'self' ${cspHash(inline.scripts[0] ?? "")}`);
    expect(policy).toContain(`style-src 'self' ${cspHash(inline.styles[0] ?? "")}`);
    expect(policy).not.toContain("unsafe-inline");
    expect(policy).not.toContain("unsafe-eval");
  });

  it("allows only the site and Turnstile when no tag is set", () => {
    const policy = contentSecurityPolicy({ scripts: [], styles: [] }, NO_TAGS);
    expect(policy).toBe(
      [
        "default-src 'self'",
        "script-src 'self' https://challenges.cloudflare.com",
        "style-src 'self'",
        "img-src 'self' blob:",
        "font-src 'self'",
        "media-src 'self'",
        "connect-src 'self'",
        "frame-src https://challenges.cloudflare.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "require-trusted-types-for 'script'",
        "report-uri /api/csp-reports",
        "report-to csp",
      ].join("; "),
    );
  });

  it("adds each tag’s hosts only when the tag is set", () => {
    const policy = contentSecurityPolicy({ scripts: [], styles: [] }, EVERY_TAG);
    for (const host of [
      "https://www.googletagmanager.com",
      "https://connect.facebook.net",
      "https://td.doubleclick.net",
    ]) {
      expect(policy).toContain(host);
    }
    const metaOnly = contentSecurityPolicy({ scripts: [], styles: [] }, { ...NO_TAGS, metaPixel: "1" });
    expect(metaOnly).toContain("https://connect.facebook.net");
    expect(metaOnly).not.toContain("google");
  });

  it("lets GA4 alone send its hits, Google signals' among them", () => {
    const policy = contentSecurityPolicy({ scripts: [], styles: [] }, { ...NO_TAGS, ga4: "G-TEST000000" });
    const sources = (name: string) =>
      (policy.split("; ").find((directive) => directive.startsWith(`${name} `)) ?? "").split(" ");
    for (const host of [
      "https://analytics.google.com",
      "https://*.analytics.google.com",
      "https://*.google-analytics.com",
      "https://*.g.doubleclick.net",
      "https://www.google.com",
      // Google signals sends from the visitor's own Google domain, India's for nearly every one of ours.
      "https://www.google.co.in",
    ]) {
      expect(sources("connect-src")).toContain(host);
    }
    expect(sources("img-src")).toContain("https://*.g.doubleclick.net");
    expect(sources("img-src")).toContain("https://www.google.co.in");
    expect(sources("script-src")).not.toContain("https://www.google.com");
  });

  // Trusted Types' policies take a script's address from these hosts alone, so a tag the policy allows still loads.
  it("allows scripts from the hosts Trusted Types takes a script's address from, and no other", () => {
    const policy = contentSecurityPolicy({ scripts: [], styles: [] }, EVERY_TAG);
    const scripts = (policy.split("; ").find((directive) => directive.startsWith("script-src ")) ?? "").split(" ");
    expect(scripts.filter((source) => source.startsWith("https://")).sort()).toEqual([...SCRIPT_ORIGINS].sort());
  });

  it("fits Cloudflare’s line limit with every tag and a dozen inline scripts", () => {
    const scripts = Array.from({ length: 12 }, (_, i) => `console.log(${String(i)})`);
    const file = headersFile(true, contentSecurityPolicy({ scripts, styles: ["a{}", "b{}"] }, EVERY_TAG));
    for (const line of file.split("\n")) expect(line.length).toBeLessThanOrEqual(HEADER_LINE_LIMIT);
  });
});

describe("the headers file", () => {
  it("sends HSTS, the referrer policy and no camera, except on /try", () => {
    const file = headersFile(true, "default-src 'self'");
    // The same as the apps send (packages/web-kit/headers.ts), for every host under the site's.
    expect(file).toContain("  Strict-Transport-Security: max-age=63072000; includeSubDomains\n");
    expect(file).toContain("  Referrer-Policy: strict-origin-when-cross-origin\n");
    expect(file).toMatch(/\/\*\n[\s\S]*Permissions-Policy: camera=\(\),/);
    expect(file).toContain("/try\n  ! Permissions-Policy\n  Permissions-Policy: camera=(self),");
    expect(file).not.toContain("X-Robots-Tag");
  });

  // A refusal in a real browser left no trace, and nothing kept a page opened from the site from reaching back into it.
  it("has every refusal reported, Trusted Types enforced, and keeps an opened page apart", () => {
    const policy = contentSecurityPolicy({ scripts: [], styles: [] }, NO_TAGS);
    expect(policy).toMatch(/; require-trusted-types-for 'script'; report-uri \/api\/csp-reports; report-to csp$/);
    const file = headersFile(true, policy);
    expect(file).toContain('  Reporting-Endpoints: csp="/api/csp-reports"\n');
    expect(file).not.toContain("Content-Security-Policy-Report-Only");
    expect(file).toContain("  Cross-Origin-Opener-Policy: same-origin\n");
  });

  it("keeps staging and local out of search engines", () => {
    expect(headersFile(false, "x")).toContain("X-Robots-Tag: noindex, nofollow");
    expect(robotsFile(false)).toBe("User-agent: *\nDisallow: /\n");
    expect(robotsFile(true)).toContain("Sitemap: https://maneman.in/sitemap.xml");
  });
});

// A security researcher found no contact (RFC 9116).
describe("security.txt", () => {
  it("names the security mailbox, then the business’s WhatsApp, and lapses a year after the build", () => {
    const built = new Date("2026-10-05T00:00:00.000Z");
    expect(securityTxt(built)).toBe(
      "Contact: mailto:security@maneman.in\nContact: https://wa.me/919034572990\nExpires: 2027-10-05T00:00:00.000Z\n" +
        "Preferred-Languages: en\n",
    );
  });
});

describe("the sitemap", () => {
  // The referral landing answers every /r/:code, each one a person's own invite, and /stop and /pay open from a
  // person's own message; none is indexed.
  it("lists each page by its address, and neither the 404, the referral landing, /stop nor /pay", () => {
    const files = [
      "index.html",
      "try.html",
      "404.html",
      "privacy.html",
      "r.html",
      "stop.html",
      "pay.html",
      "pay-again.html",
    ];
    const paths = files.map(pagePath).filter((path) => path !== null);
    expect(paths).toEqual(["/", "/try", "/privacy"]);
    expect(sitemapFile(paths)).toContain("<loc>https://maneman.in/try</loc>");
  });

  // Each guide is built as guides/<slug>.html, a folder down.
  it("lists a page a folder down by its address, as the guides are", () => {
    expect(pagePath("guides/hair-patch-or-transplant.html")).toBe("/guides/hair-patch-or-transplant");
    expect(sitemapFile(["/guides/hair-patch-or-transplant"])).toContain(
      "<loc>https://maneman.in/guides/hair-patch-or-transplant</loc>",
    );
  });
});

describe("the sitemap's dates", () => {
  it("give a page the day its words last changed, and a page with none no date", () => {
    const sitemap = sitemapFile(["/", "/guides/wig"], new Map([["/guides/wig", "2026-03-04"]]));
    expect(sitemap).toContain("<url><loc>https://maneman.in/</loc></url>");
    expect(sitemap).toContain("<url><loc>https://maneman.in/guides/wig</loc><lastmod>2026-03-04</lastmod></url>");
  });

  it("are the guide's own, the newest guide's for their list, and a policy's version", () => {
    const dates = pageDates("production", ["Gurgaon"]);
    for (const guide of guides) expect(dates.get(`/guides/${guide.slug}`)).toBe(guide.updated);
    expect(dates.get("/guides")).toBe(
      guides
        .map((guide) => guide.updated)
        .sort()
        .at(-1),
    );
    const { date } = legalPages.aftercare.version;
    expect(new Date(`${dates.get("/aftercare") ?? ""}T00:00:00Z`)).toEqual(new Date(`${date} UTC`));
  });
});

describe("llms.txt", () => {
  it("names us, says what we do and links each page in full", () => {
    const links = [{ name: "Home", path: "/", about: "Where to start." }];
    expect(llmsFile("Mane Man", "Hair patches.", [{ heading: "Pages", links }])).toBe(
      "# Mane Man\n\n> Hair patches.\n\n## Pages\n\n- [Home](https://maneman.in/): Where to start.\n",
    );
  });
});

describe("a page's stylesheets", () => {
  const link = (file: string) => `<link rel="stylesheet" href="/_astro/${file}">`;
  const page = `<head>${link("Faq.a1.css")}${link("Site.b2.css")}<link rel="icon" href="/favicon.ico">${link("Field.c3.css")}</head>`;

  it("are read in the order they apply", () => {
    expect(linkedStylesheets(page)).toEqual(["Faq.a1.css", "Site.b2.css", "Field.c3.css"]);
  });

  it("become one, where the first was", () => {
    expect(withOneStylesheet(page, "page.d4.css")).toBe(
      `<head>${link("page.d4.css")}<link rel="icon" href="/favicon.ico"></head>`,
    );
  });
});
