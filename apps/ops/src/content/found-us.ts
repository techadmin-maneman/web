// How a client found us, on their page, and a lead taken on a call (docs/decisions/0288-attribution-and-conversions.md).
// No design draws them; every word here is ours.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const foundUs = {
  title: "How they found us",
  rows: {
    channel: "Channel",
    lastTouch: "Last touch",
    firstTouch: "First touch",
    touches: "Visits, chats and calls",
    heardFrom: "How they heard of us",
    sharing: "Google and Meta",
  },
  /** "Google Ads · gurgaon-search · 12 Nov" */
  touch: (channel: string, campaign: string | null, day: string) =>
    keptWhole(campaign === null ? `${channel} · ${day}` : `${channel} · ${campaign} · ${day}`),
  /** "Society activation: Green Valley Towers" */
  link: (name: string) => keptWhole(`Link: ${name}`),
  notAsked: "Not asked yet",
  /** "Instagram or Facebook · not asked": their channel says it, and nobody has asked them. */
  byChannel: (answer: string) => keptWhole(`${answer} · not asked`),
  other: "In their words",
  sharing: "Shared, hashed",
  stopped: (day: string) => keptWhole(`Stopped ${day}`),
  stopping: {
    open: "Stop sharing",
    label: (name: string) => keptWhole(`Stop sharing ${name}’s details with Google and Meta`),
    warning: (name: string) => keptWhole(`Stop sharing ${name}’s details with Google and Meta? This cannot be undone.`),
    confirm: "Stop sharing",
    sending: "Stopping…",
  },
  none: "Nothing recorded of how they found us.",
  /** Tagging them to a campaign link, from their first touch's row, and what it then says. */
  tagging: {
    open: "Tag to a link",
    again: "Change the link",
    title: (name: string) => keptWhole(`Tag ${name} to a link`),
    save: "Tag to this link",
    saving: "Tagging…",
    tagged: (link: string) => keptWhole(`Tagged to ${link}.`),
    /** "Tagged by asha@maneman.in, 22 Sep" */
    by: (who: string, day: string) => keptWhole(`Tagged by ${who}, ${day}`),
    /** "Was Organic search · 14 Sep" */
    was: (touch: string) => keptWhole(`Was ${touch}`),
    removing: {
      open: "Remove tag",
      label: (name: string) => keptWhole(`Remove ${name}’s tag`),
      warning: (recorded: string | null) =>
        keptWhole(
          recorded === null
            ? "Remove the tag? Nothing else is recorded of how they found us."
            : `Remove the tag? First touch goes back to ${recorded}.`,
        ),
      confirm: "Remove tag",
      sending: "Removing…",
    },
    removed: "Tag removed.",
  },
  call: {
    open: "Add a client",
    name: "Name",
    mobile: "Mobile number",
    /** Their city until they give an address (docs/decisions/0307-the-people-rulings.md). */
    pincode: "Pincode (optional)",
    city: "City (optional)",
    channel: "How they heard of us",
    choose: "Choose",
    save: "Add client",
    saving: "Saving…",
    /** Their channels, as ops pick them on a call: the codes are src/policy/channels.ts's. */
    channels: {
      google_ads: "A Google ad",
      meta_ads: "An Instagram or Facebook ad",
      chatgpt_ads: "A ChatGPT ad",
      reddit_ads: "A Reddit ad",
      other_ads: "Another ad",
      referral: "A friend",
      partner: "A salon or partner",
      society: "A society event",
      organic_search: "Searched online",
      business_profile: "Found us on Google Maps",
      organic_social: "Social media",
      direct: "Already knew us",
    },
    /** What Save lead waits for, said beneath it. */
    missing: {
      name: "Type their name.",
      mobile: "Type their ten-digit mobile.",
      pincode: "Check the pincode, or leave it blank.",
      channel: "Pick how they heard of us.",
    },
    saved: "Client added.",
    known: "Already on record. The call is saved there.",
    open_client: "Open their record",
  },
  errors: {
    link_id: "That link was deleted. Choose another.",
    heard_from: "Pick how they heard of us.",
    heard_from_other: "Type what they said.",
    name: "Type their name.",
    mobile: "Type a ten-digit Indian mobile number.",
    pincode: "Check the pincode.",
    city: "Pick a city.",
    invalid_request: "Check the fields marked.",
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
