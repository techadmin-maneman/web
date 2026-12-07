// The page a campaign link sends its visitor to, chosen as it is made (docs/decisions/0351-a-campaign-links-landing.md):
// /book, the home page, the try-on, the range, a hair system's or its city's Areas page, each with the link's tags and
// code; a retired link's page alone; and an Areas page only for a city the site shows. Every name and number here is
// made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addCampaignLink, retireCampaignLink, type NewLink } from "../../../src/domain/growth/campaign-links.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { site } from "../site/consultations-fixtures.ts";

const CHANGE = { actor: { kind: "staff", id: "growth@maneman.in" }, requestId: "r", now: new Date() } as const;

const offer = (landing: NewLink["landing"], city: string | null = "Gurgaon"): NewLink => ({
  kind: "offer",
  name: `Diwali ${landing}`,
  utmSource: "meta",
  utmMedium: "paid_social",
  utmCampaign: "gurgaon-diwali",
  city,
  discountCodeId: null,
  landing,
});

async function made(link: NewLink) {
  const answer = await addCampaignLink(env.DB, { ...CHANGE, link });
  if (typeof answer === "string") throw new Error(answer);
  return answer;
}

const landingOf = async (kind: "s" | "o", slug: string) =>
  (await (await request(site(), `/api/links/${kind}/${slug}`)).json<{ landing: string }>()).landing;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122002', 'DLF Phase 1', 'Gurgaon', 1)",
  ).run();
});

describe("a campaign link's landing", () => {
  it("sends the visitor to the page chosen, with the link's tags and code", async () => {
    const home = await made(offer("home"));
    const tryOn = await made(offer("try"));
    const areas = await made(offer("areas"));
    const tags = "utm_source=meta&utm_medium=paid_social&utm_campaign=gurgaon-diwali";

    expect(await landingOf("o", home.slug)).toBe(`/?${tags}&offer=${home.code}`);
    expect(await landingOf("o", tryOn.slug)).toBe(`/try?${tags}&offer=${tryOn.code}`);
    expect(await landingOf("o", areas.slug)).toBe(`/areas/gurgaon?${tags}&offer=${areas.code}`);
    expect(areas.landing).toBe("areas");
  });

  it("sends the visitor to the range, or to the hair system it is for", async () => {
    const tags = "utm_source=meta&utm_medium=paid_social&utm_campaign=gurgaon-diwali";
    const range = await made(offer("range", null));
    expect(await landingOf("o", range.slug)).toBe(`/hair-systems?${tags}&offer=${range.code}`);
    for (const system of ["essential", "active", "natural", "celebrity"] as const) {
      const link = await made(offer(system, null));
      expect(link.landing).toBe(system);
      expect(await landingOf("o", link.slug)).toBe(`/hair-systems/${system}?${tags}&offer=${link.code}`);
    }
  });

  it("gives a society's pincode to /book alone, which fills it in", async () => {
    const society = (landing: NewLink["landing"]): NewLink => ({
      kind: "society",
      name: `Green Valley ${landing}`,
      pincode: "122002",
      heldDate: "2026-09-26",
      costs: [],
      discountCodeId: null,
      landing,
    });
    const book = await made(society("book"));
    const home = await made(society("home"));
    const active = await made(society("active"));

    expect(await landingOf("s", book.slug)).toContain("&pincode=122002");
    expect(await landingOf("s", home.slug)).not.toContain("pincode");
    expect(await landingOf("s", active.slug)).toMatch(/^\/hair-systems\/active\?(?!.*pincode)/);
  });

  it("sends a retired link's visitor to its page alone", async () => {
    const tryOn = await made(offer("try"));
    await retireCampaignLink(env.DB, { ...CHANGE, id: tryOn.id });

    expect(await landingOf("o", tryOn.slug)).toBe("/try");
  });

  it("sends an Areas link to /book, with its tags and code, once the site no longer shows its city", async () => {
    const areas = await made(offer("areas"));
    const retired = await made(offer("areas"));
    await retireCampaignLink(env.DB, { ...CHANGE, id: retired.id });
    await env.DB.prepare("UPDATE serviceable_pincodes SET served = 0 WHERE city = 'Gurgaon'").run();

    expect(await landingOf("o", areas.slug)).toBe(
      `/book?utm_source=meta&utm_medium=paid_social&utm_campaign=gurgaon-diwali&offer=${areas.code}`,
    );
    expect(await landingOf("o", retired.slug)).toBe("/book");
  });

  it("refuses an Areas page to a link with no city, or with one the site does not show", async () => {
    expect(await addCampaignLink(env.DB, { ...CHANGE, link: offer("areas", null) })).toBe("no_areas_page");
    // Noida is a city of ours with no pincode served, so the site has no Areas page for it.
    expect(await addCampaignLink(env.DB, { ...CHANGE, link: offer("areas", "Noida") })).toBe("no_areas_page");
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const refused = await request(ops, "/api/campaign-links", {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "offer",
        name: "Diwali national",
        utm_source: "meta",
        utm_medium: "paid_social",
        utm_campaign: "national-diwali",
        landing: "areas",
      }),
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["landing"] } });
  });

  it("is /book for a link made without naming one, as every link was", async () => {
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const answer = await request(ops, "/api/campaign-links", {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "offer",
        name: "Plain",
        utm_source: "google",
        utm_medium: "cpc",
        utm_campaign: "gurgaon-plain",
      }),
    });
    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ landing: "book" });
  });
});
