// The rules the call library's own item says as Settings has them (docs/decisions/0454-the-call-library.md): moving and
// cancelling, another brand's hair patch, and referrals. No amount is in them: an agent never says one.

import type { VisitType } from "../config/visit-types.ts";
import type { Charge, Charges } from "./moving-a-visit.ts";
import { TEXT_AT_MOST } from "./library.ts";
import type { ReferralReward } from "./referral-reward.ts";

/** A part of the item: its title, then a line each. */
export interface LibraryPart {
  readonly title: string;
  readonly lines: readonly string[];
}

export interface RulesNow {
  readonly noticeHours: number;
  readonly lateCharges: Charges;
  readonly referral: ReferralReward;
  /** Whether a service of another brand's hair patch is offered. */
  readonly servicesOthers: boolean;
}

const KINDS: readonly (readonly [VisitType, string])[] = [
  ["consultation", "a demo"],
  ["first_fit", "a first fit"],
  ["service", "a service visit"],
  ["replacement", "a new hair patch"],
];

/** "Gurgaon, Delhi and Noida". */
const joined = (names: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string =>
  new Intl.ListFormat("en-GB", { type }).format(names);

const counted = (count: number, one: string): string => `${String(count)} ${one}${count === 1 ? "" : "s"}`;

function movingLines({ noticeHours, lateCharges }: RulesNow): string[] {
  const how = "A visit can be moved or cancelled in the app, or by asking us on WhatsApp.";
  const charged = (charge: Charge) => KINDS.filter(([kind]) => lateCharges[kind] === charge).map(([, name]) => name);
  if (charged("nothing").length === KINDS.length) return [how, "It is free at any time."];
  const after = (charge: Charge, says: (names: string) => string) => {
    const names = charged(charge);
    return names.length === 0 ? [] : [`After that, ${says(joined(names, "disjunction"))}`];
  };
  return [
    how,
    `It is free until ${counted(noticeHours, "hour")} before the visit.`,
    ...after("nothing", (names) => `${names} is still free to move or cancel.`),
    ...after("late_fee", (names) => `${names} has a late fee.`),
    ...after("visit", (names) => `what was paid for ${names} is not given back, and a free visit is used up.`),
  ];
}

const othersLines = ({ servicesOthers }: RulesNow): string[] =>
  servicesOthers
    ? [
        "We service a hair patch from another brand, at home.",
        "We handle it with care. We can’t guarantee a hair patch we didn’t supply.",
      ]
    : ["We service only the hair patches we supply."];

function referralLines({ referral }: RulesNow): string[] {
  const { referrer_visits: theirs, friend_visits: friends, valid_days: days } = referral;
  if (theirs === 0 && friends === 0) return ["There is no reward for inviting a friend now."];
  const free = (count: number) => counted(count, "free service visit");
  const earned = [
    ...(theirs > 0 ? [`whoever invited them gets ${free(theirs)}`] : []),
    ...(friends > 0 ? [`the friend gets ${free(friends)}`] : []),
  ];
  return [
    `Once an invited friend’s first fit is done, ${joined(earned)}.`,
    `A free visit can be used for ${counted(days, "day")}.`,
  ];
}

export const ruleParts = (rules: RulesNow): LibraryPart[] => [
  { title: "Moving or cancelling a visit", lines: movingLines(rules) },
  { title: "A hair patch from another brand", lines: othersLines(rules) },
  { title: "Inviting a friend", lines: referralLines(rules) },
];

/** What is served: the cities in their order, and each one's areas, A to Z, and its pincodes. */
export interface Served {
  readonly cities: readonly string[];
  readonly areas: Readonly<Record<string, readonly string[]>>;
  readonly pincodes: Readonly<Record<string, readonly string[]>>;
}

/** The most the areas may take of what a file may hold: past it only the pincodes are said, so a kind of call has room. */
const AREAS_AT_MOST = TEXT_AT_MOST / 3;

/** The cities served, the areas in each, as the site's booking page names them, and its pincodes. */
export function areasPart({ cities, areas, pincodes }: Served): LibraryPart {
  const title = "Areas served";
  if (cities.length === 0) return { title, lines: ["No area is open yet."] };
  const first = `We come to homes in ${joined(cities)}, by pincode.`;
  const codes = (city: string) => `Pincodes in ${city}: ${(pincodes[city] ?? []).join(", ")}.`;
  const named = cities.flatMap((city) => [`${city}: ${(areas[city] ?? []).join(", ")}.`, codes(city)]);
  return { title, lines: [first, ...(named.join("\n").length > AREAS_AT_MOST ? cities.map(codes) : named)] };
}
