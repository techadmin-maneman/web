// The Cohorts page's words (docs/posthog/DESIGN.md). No design draws it; every word here is ours.

import { quantity } from "@maneman/web-kit/figures";

export const cohorts = {
  title: "Cohorts",
  /** Beside the page's title: the cohorts shown. */
  count: (count: number) => (count === 1 ? "1 cohort" : `${quantity(count)} cohorts`),
  find: "Find a cohort",
  open: (name: string) => `Open ${name}`,
  none: "No cohorts yet.",
  /** Beneath it: how Growth bring one in. */
  noneHow: "In PostHog, add [console] to a cohort’s description.",
  columns: {
    name: "Cohort",
    members: "Clients",
    joined: "Joined today",
    posthog: "In PostHog",
    synced: "Updated",
  },
  members: {
    find: "Find a client",
    none: "No clients in it now.",
    columns: { name: "Client", city: "City", stage: "Stage", joined: "Joined", reach: "Reach by" },
    reach: { whatsapp: "WhatsApp", call: "Call", none: "Don’t contact" },
  },
  send: {
    errors: { template_awaiting: "WhatsApp hasn’t approved this message yet." },
  },
} as const;
