// What a client's channel says of how they heard of us (ADR 0389): an answer where it leaves no doubt, and none where
// they must be asked.

import { describe, expect, it } from "vitest";
import { CHANNEL_CODES } from "../../../src/policy/channels.ts";
import { heardByChannel } from "../../../src/policy/heard-from.ts";

describe("how a client heard of us, by their channel", () => {
  it("is told by an ad, a search, Maps, a society, a friend and a partner, and by no other channel", () => {
    expect(Object.fromEntries(CHANNEL_CODES.map((code) => [code, heardByChannel(code)]))).toEqual({
      google_ads: "google",
      meta_ads: "instagram_facebook",
      chatgpt_ads: null,
      reddit_ads: null,
      other_ads: null,
      referral: "friend",
      organic_search: "google",
      business_profile: "google",
      direct: null,
      partner: "salon_partner",
      society: "society",
      organic_social: null,
      referral_site: null,
      whatsapp: null,
      phone: null,
      email: null,
    });
  });

  it("is not told for a client with no channel", () => {
    expect(heardByChannel(null)).toBeNull();
  });
});
