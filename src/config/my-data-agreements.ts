// The readable copy's parts for what a client agreed to: each consent, and each time they agreed to the terms
// (./my-data.ts).

import { COHORT_TEMPLATE_NAMES } from "./message-templates.ts";
import { code, named, text, time, words, yesNo, type Part } from "./my-data-fields.ts";

export const CONSENTS_PART: Part = {
  title: "What you agreed to",
  fields: {
    purpose: { label: "For", as: "purpose" },
    granted: yesNo("Agreed"),
    notice_version: { label: "What you were shown", as: "notice" },
    source: words("Where"),
    created_at: time("When"),
  },
};

const USAGE_CHOICES_PART: Part = {
  title: "Measuring how you use the app",
  fields: {
    measured: yesNo("Measured"),
    source: words("Where"),
    created_at: time("When"),
  },
};

const USAGE_KEYS_PART: Part = {
  title: "The key your use of our site and app is measured under",
  fields: {
    usage_key: code("Key"),
    created_at: time("Made"),
    forgotten_at: time("Forgotten"),
  },
};

const USAGE_COHORTS_PART: Part = {
  title: "The groups your use of our site and app placed you in",
  fields: {
    name: words("Group"),
    joined_at: time("Joined"),
    left_at: time("Left"),
  },
};

const COHORT_SENDS_PART: Part = {
  title: "Our messages to the groups you were in",
  fields: {
    name: words("Group"),
    template: named("Message", COHORT_TEMPLATE_NAMES),
    created_at: time("Written"),
    sent_at: time("Sent"),
  },
};

const USAGE_EVENTS_PART: Part = {
  title: "Your visits, payments, issues and our messages, for PostHog",
  fields: {
    event: words("What happened"),
    occurred_at: time("When"),
    by_link: yesNo("Paid by a payment link"),
    state: words("Sent"),
    sent_at: time("Sent at"),
    created_at: time("Recorded"),
  },
};

/** Measuring their use of our site and app: whether they are, the key it is under, and what PostHog was told. */
export const USAGE_PARTS = {
  usage_choices: USAGE_CHOICES_PART,
  usage_keys: USAGE_KEYS_PART,
  usage_cohort_members: USAGE_COHORTS_PART,
  cohort_sends: COHORT_SENDS_PART,
  usage_events: USAGE_EVENTS_PART,
};

/** What they agreed to: our terms, and that we cannot guarantee a patch we did not supply. */
export const TERMS_PARTS = {
  terms_acceptances: {
    title: "The terms you agreed to",
    fields: {
      terms_version: text("Terms and Conditions version"),
      privacy_version: text("Privacy Policy version"),
      source: words("Where"),
      created_at: time("When"),
    },
  },
  own_patch_acceptances: {
    title: "Having your own hair patch serviced",
    fields: {
      accepted_at: time("You accepted that we can’t guarantee a hair patch we didn’t supply"),
      terms_version: text("Version of those words"),
      asked_at: time("Last asked at a visit"),
      asks: text("Times asked"),
    },
  },
} satisfies Readonly<Record<string, Part>>;
