// A campaign's city, for its spend and the nightly copy: the one its name starts with
// (docs/decisions/0148-the-channel-rule.md), else the one its campaign link was made for
// (docs/decisions/0399-one-tap-on-an-ad-one-landing.md), else none, as for a national campaign.

import { campaignCity, isNational } from "../../policy/channels.ts";

/** A campaign as its name is matched, however its case or spaces were typed. */
const named = (campaign: string) => campaign.trim().toLowerCase();

export async function campaignCities(db: D1Database): Promise<(campaign: string) => string | null> {
  const [cityRows, linkRows] = await Promise.all([
    db.prepare("SELECT name FROM cities").all<{ name: string }>(),
    db
      .prepare("SELECT utm_campaign, city FROM campaign_links WHERE city IS NOT NULL ORDER BY created_at")
      .all<{ utm_campaign: string; city: string }>(),
  ]);
  const cities = cityRows.results.map((row) => row.name);
  const ofLinks = new Map(linkRows.results.map((row) => [named(row.utm_campaign), row.city]));
  return (campaign) =>
    isNational(campaign) ? null : (campaignCity(campaign, cities) ?? ofLinks.get(named(campaign)) ?? null);
}
