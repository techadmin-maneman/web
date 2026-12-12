// What a client told us when asked how they heard of us (docs/decisions/0288-attribution-and-conversions.md). Ops pick
// it in the console, with words of their own for "other". It is kept beside the channel the touches give
// (./channels.ts), never in place of it, so the two can be set side by side.

import type { ChannelCode } from "./channels.ts";

export const HEARD_FROM = [
  { code: "google", label: "Google" },
  { code: "instagram_facebook", label: "Instagram or Facebook" },
  { code: "youtube", label: "YouTube" },
  { code: "friend", label: "Friend or family" },
  { code: "society", label: "Society event" },
  { code: "salon_partner", label: "Salon or partner" },
  { code: "whatsapp", label: "WhatsApp" },
  { code: "flyer", label: "Flyer or poster" },
  { code: "other", label: "Other" },
] as const;

export type HeardFrom = (typeof HEARD_FROM)[number]["code"];

export const HEARD_FROM_CODES = HEARD_FROM.map((each) => each.code) as [HeardFrom, ...HeardFrom[]];

/**
 * The channels that leave no doubt of how a client heard of us, each with its answer
 * (docs/decisions/0389-how-they-heard-of-us-from-the-channel.md). A chat, a call, a social post, another site and
 * Direct say only how they reached us, so those clients are asked.
 */
const BY_CHANNEL: Readonly<Partial<Record<ChannelCode, HeardFrom>>> = {
  google_ads: "google",
  organic_search: "google",
  business_profile: "google",
  meta_ads: "instagram_facebook",
  society: "society",
  referral: "friend",
  partner: "salon_partner",
};

export const TELLING_CHANNELS = Object.keys(BY_CHANNEL);

/** How a client heard of us as their channel tells it, until ops ask them; null where it does not. */
export const heardByChannel = (channel: ChannelCode | null): HeardFrom | null =>
  channel === null ? null : (BY_CHANNEL[channel] ?? null);

/** The longest "other" ops may type. */
export const HEARD_FROM_OTHER_MAX = 80;
