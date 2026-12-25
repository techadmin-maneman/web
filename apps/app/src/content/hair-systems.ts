// Your hair system and the four compared (design/client-redesign, the piece and compare screens;
// docs/decisions/0253-replacement-when-due-and-change-of-hair-system.md).

import { everyDays } from "../lib/written.ts";
import { counted } from "@maneman/web-kit/figures";
import type { RangeFacts } from "@maneman/web-kit/range";
import { keptWhole } from "@maneman/web-kit/kept-whole";

const capitalised = (words: string): string => keptWhole(`${words.charAt(0).toUpperCase()}${words.slice(1)}`);

/** "Under a month", "1 month", "6 months". */
const monthsLength = (months: number): string => (months === 0 ? "under a month" : counted(months, "month", "months"));

export const hairSystems = {
  wearing: "Wearing now",
  fitted: "Fitted",
  replaceDue: "Replacement due",
  lastService: "Last service",
  noneYet: "None yet",
  nextDue: "Next due",
  replacement: "Replacement",
  openNow: "Open now",
  opens: (date: string) => keptWhole(`Opens ${date}`),
  worn: "Every hair patch you’ve worn",
  /** "14 Mar 2026 to now · 8 months". */
  span: (from: string, to: string | null, months: number) =>
    keptWhole(`${from} to ${to ?? "now"} · ${monthsLength(months)}`),
  fittingVisit: "Fitting visit",
  /** One of another brand's, where nobody has said which, or of what type. */
  anotherBrands: "Another brand’s hair patch",
  wornNow: "Now",
  wornUntil: (month: string) => keptWhole(`Until ${month}`),
  compare: "Compare the four hair patches",
  compareMeta: "You can change at each replacement",
  none: "No hair patch on record yet.",
  /** The four compared. */
  lede: "All fitted and serviced at home.",
  firstFit: "First fit",
  replacementPrice: "Replacement",
  lasts: "Lasts",
  months: (months: number) => keptWhole(counted(months, "month", "months")),
  service: "Service",
  /** A service visit's price, on Your hair system: "Rs. 2,000 a visit". */
  perVisit: (amount: string) => keptWhole(`${amount} a visit`),
  every: everyDays,
  /** A service visit's interval with no price beside it, before the consultation: "Every 4 weeks". */
  everyAlone: (days: number) => capitalised(everyDays(days)),
  /** Before the consultation, when no price is given. */
  ledeUnpriced: "Your technician quotes the price at your demo.",
  /** A first fit's or a replacement's price in its parts: "Hair patch Rs. 25,000 + service visit Rs. 1,200". */
  parts: (hairSystem: string, serviceVisit: string) =>
    keptWhole(`Hair patch ${hairSystem} + service visit ${serviceVisit}`),
  /** Each hair system's three points, the range's facts: "Made for everyday wear", "Fine mono base", "Good hairline". */
  points: (facts: RangeFacts): string[] => [
    `Made for ${facts.madeFor.charAt(0).toLowerCase()}${facts.madeFor.slice(1)}`,
    `${facts.base} base`,
    `${facts.hairline} hairline`,
  ],
  failed: "We couldn’t load the hair patches.",
} as const;
