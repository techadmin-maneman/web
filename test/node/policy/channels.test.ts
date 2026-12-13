// The channel rule (ADR 0288): a code of ours first, then a paid click, the campaign tags, the page before, a call's
// pick and how the touch reached us; a client's channel is their first touch's unless a code came before booking; and a
// campaign's city by the first word of its name.

import { describe, expect, it } from "vitest";
import {
  campaignCity,
  carriesCampaign,
  clientChannel,
  touchChannel,
  type Touch,
} from "../../../src/policy/channels.ts";

const NONE: Touch = {
  utmSource: null,
  utmMedium: null,
  utmCampaign: null,
  gclid: null,
  gbraid: null,
  wbraid: null,
  fbclid: null,
  ctwaClid: null,
  referrer: null,
  code: null,
  declared: null,
  via: "site",
};

describe("a touch's channel", () => {
  it("is the code's first: a friend's invite, a partner's code, a society's code, over a paid click", () => {
    expect(touchChannel({ ...NONE, gclid: "abc", code: "friend" })).toBe("referral");
    expect(touchChannel({ ...NONE, gclid: "abc", code: "partner" })).toBe("partner");
    expect(touchChannel({ ...NONE, gclid: "abc", utmSource: "meta", utmMedium: "paid_social", code: "society" })).toBe(
      "society",
    );
  });

  it("is Google Ads on any of Google's click IDs, over the campaign tags", () => {
    expect(touchChannel({ ...NONE, gclid: "abc" })).toBe("google_ads");
    expect(touchChannel({ ...NONE, gbraid: "abc" })).toBe("google_ads");
    expect(touchChannel({ ...NONE, wbraid: "abc" })).toBe("google_ads");
    expect(touchChannel({ ...NONE, gclid: "abc", utmSource: "meta", utmMedium: "paid_social" })).toBe("google_ads");
  });

  it("is Meta Ads on a click-to-WhatsApp ad, or Meta's click ID with a paid tag, but not its click ID alone", () => {
    expect(touchChannel({ ...NONE, ctwaClid: "x", via: "whatsapp" })).toBe("meta_ads");
    expect(touchChannel({ ...NONE, utmSource: "instagram", utmMedium: "paid_social", fbclid: "x" })).toBe("meta_ads");
    expect(touchChannel({ ...NONE, fbclid: "x" })).toBe("organic_social");
  });

  it("reads the tags whatever their case: a paid Google tag, a society's offline tag, an organic source", () => {
    expect(touchChannel({ ...NONE, utmSource: "Google", utmMedium: "CPC" })).toBe("google_ads");
    expect(touchChannel({ ...NONE, utmSource: "society", utmMedium: "offline" })).toBe("society");
    expect(touchChannel({ ...NONE, utmSource: "salon", utmMedium: "offline" })).toBe("partner");
    expect(touchChannel({ ...NONE, utmSource: "bing" })).toBe("organic_search");
    expect(touchChannel({ ...NONE, utmSource: "youtube", utmMedium: "social" })).toBe("organic_social");
  });

  it("gives a paid tag to whoever sells the ad, and one it does not know to the other ads", () => {
    const ad = (utmSource: string, rest: Partial<Touch> = {}) =>
      touchChannel({ ...NONE, utmMedium: "cpc", ...rest, utmSource });
    expect(ad("chatgpt")).toBe("chatgpt_ads");
    expect(ad("ChatGPT.com", { utmMedium: "paid" })).toBe("chatgpt_ads");
    expect(ad("reddit", { referrer: "https://www.reddit.com/" })).toBe("reddit_ads");
    expect(ad("youtube", { utmMedium: "display" })).toBe("google_ads");
    expect(ad("whatsapp")).toBe("meta_ads");
    expect(ad("bing")).toBe("other_ads");
    expect(ad("partner", { referrer: "https://www.google.com/" })).toBe("other_ads");
    expect(ad("chatgpt", { code: "friend" })).toBe("referral");
    expect(ad("chatgpt", { gclid: "abc" })).toBe("google_ads");
    expect(ad(" ", { fbclid: "x" })).toBe("organic_social");
  });

  it("is no ad's without a paid tag, and an e-mail's by the e-mail tag", () => {
    expect(touchChannel({ ...NONE, utmSource: "chatgpt.com", referrer: "https://chatgpt.com/" })).toBe("referral_site");
    expect(touchChannel({ ...NONE, utmSource: "reddit", utmMedium: "social" })).toBe("organic_social");
    expect(touchChannel({ ...NONE, utmSource: "newsletter", utmMedium: "email" })).toBe("email");
  });

  it("is Business Profile for the Google Business Profile's tagged link, and organic search untagged", () => {
    const profile = { ...NONE, utmSource: "google", utmMedium: "organic", utmCampaign: "GBP" };
    expect(touchChannel(profile)).toBe("business_profile");
    expect(touchChannel({ ...profile, utmMedium: "cpc" })).toBe("google_ads");
    expect(touchChannel({ ...NONE, referrer: "https://www.google.com/" })).toBe("organic_search");
  });

  it("falls to the page before: a search engine, a social site, another site; ours and the payment page are none", () => {
    expect(touchChannel({ ...NONE, referrer: "https://www.google.co.in/" })).toBe("organic_search");
    expect(touchChannel({ ...NONE, referrer: "https://l.instagram.com/?u=x" })).toBe("organic_social");
    expect(touchChannel({ ...NONE, referrer: "https://example.com/hair" })).toBe("referral_site");
    expect(touchChannel({ ...NONE, referrer: "https://app.maneman.in/visits" })).toBe("direct");
    expect(touchChannel({ ...NONE, referrer: "https://api.razorpay.com/pay" })).toBe("direct");
    expect(touchChannel({ ...NONE, referrer: "not a link" })).toBe("direct");
  });

  it("reads an Android app as its site, and a site's phone address as the site", () => {
    const app = (name: string) => touchChannel({ ...NONE, referrer: `android-app://${name}/` });
    expect(app("com.google.android.googlequicksearchbox")).toBe("organic_search");
    expect(app("com.instagram.barcelona")).toBe("organic_social");
    expect(app("com.google.android.gm")).toBe("referral_site");
    expect(touchChannel({ ...NONE, referrer: "https://www.threads.com/" })).toBe("organic_social");
    expect(touchChannel({ ...NONE, referrer: "https://www.reddit.com/r/hairloss" })).toBe("organic_social");
    expect(touchChannel({ ...NONE, referrer: "https://mobile.facebook.com/" })).toBe("organic_social");
    expect(touchChannel({ ...NONE, referrer: "https://search.google.com/" })).toBe("organic_search");
  });

  it("reads an app named for something every object has as any other site", () => {
    for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"])
      expect(touchChannel({ ...NONE, referrer: `android-app://${name}/` })).toBe("referral_site");
  });

  it("is what a call was put under, where the call carried nothing else", () => {
    expect(touchChannel({ ...NONE, via: "call", declared: "meta_ads" })).toBe("meta_ads");
    expect(touchChannel({ ...NONE, via: "call", declared: "meta_ads", code: "friend" })).toBe("referral");
  });

  it("is WhatsApp or Phone for a chat or a call with nothing to go on, and Direct for a visit", () => {
    expect(touchChannel({ ...NONE, via: "whatsapp" })).toBe("whatsapp");
    expect(touchChannel({ ...NONE, via: "call" })).toBe("phone");
    expect(touchChannel(NONE)).toBe("direct");
  });
});

describe("whether a touch moves the last touch", () => {
  it("does for anything a campaign put there, and not for a plain visit or a referrer alone", () => {
    expect(carriesCampaign({ ...NONE, utmCampaign: "gurgaon-search" })).toBe(true);
    expect(carriesCampaign({ ...NONE, utmCampaign: null, gbraid: "x" })).toBe(true);
    expect(carriesCampaign({ ...NONE, utmCampaign: null, code: "society" })).toBe(true);
    expect(carriesCampaign({ ...NONE, utmCampaign: null, via: "call", declared: "google_ads" })).toBe(true);
    expect(carriesCampaign({ ...NONE, utmCampaign: null })).toBe(false);
    expect(carriesCampaign({ ...NONE, utmCampaign: null, fbclid: "x" })).toBe(false);
    expect(carriesCampaign({ ...NONE, utmCampaign: null, referrer: "https://www.google.com/" })).toBe(false);
  });
});

describe("a client's channel", () => {
  it("is their first touch's, unless a code reached us before their first consultation was booked", () => {
    expect(clientChannel("google_ads", new Set())).toBe("google_ads");
    expect(clientChannel("google_ads", new Set(["society"]))).toBe("society");
    expect(clientChannel("direct", new Set(["society", "partner"]))).toBe("partner");
    expect(clientChannel("meta_ads", new Set(["society", "partner", "friend"]))).toBe("referral");
  });
});

describe("a campaign's city", () => {
  const cities = ["Gurgaon", "New Delhi", "Bengaluru"];

  it("is the city its name starts with, however it is written", () => {
    expect(campaignCity("gurgaon-search-hair-systems", cities)).toBe("Gurgaon");
    expect(campaignCity("New Delhi | Meta lookalike", cities)).toBe("New Delhi");
  });

  it("is none for a national campaign, or a name that starts with no city", () => {
    expect(campaignCity("national-brand-search", cities)).toBeNull();
    expect(campaignCity("gurgaonish-test", cities)).toBeNull();
  });
});
