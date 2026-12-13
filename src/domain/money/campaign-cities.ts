// A campaign's city, for its spend and the nightly copy: the one its name starts with
// (docs/decisions/0148-the-channel-rule.md), else the one its campaign links were all made for
// (docs/decisions/0399-one-tap-on-an-ad-one-landing.md), else none, as for a national campaign.

import { campaignCity, isNational } from "../../policy/channels.ts";

/** A campaign as its name is matched, however its case or spaces were typed. */
const named = (campaign: string) => campaign.trim().toLowerCase();

export async function campaignCities(db: D1Database): Promise<(campaign: string) => string | null> {
  const [cityRows, linkRows] = await Promise.all([
    db.prepare("SELECT name FROM cities").all<{ name: string }>(),
    db
      .prepare("SELECT DISTINCT utm_campaign, city FROM campaign_links")
      .all<{ utm_campaign: string; city: string | null }>(),
  ]);
  const cities = cityRows.results.map((row) => row.name);
  const ofLinks = new Map<string, string | null>();
  for (const { utm_campaign, city } of linkRows.results) {
    const campaign = named(utm_campaign);
    const agreed = !ofLinks.has(campaign) || ofLinks.get(campaign) === city;
    ofLinks.set(campaign, agreed ? city : null);
  }
  return (campaign) =>
    isNational(campaign) ? null : (campaignCity(campaign, cities) ?? ofLinks.get(named(campaign)) ?? null);
}
