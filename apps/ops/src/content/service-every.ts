// How often a client is serviced, on their hair patch card (docs/decisions/0429-a-clients-own-service-interval.md).

import { counted } from "@maneman/web-kit/figures";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

export const serviceEvery = {
  label: "Service every",
  unit: "days",
  /** Following their package: "30 days, from their package". */
  theirPackages: (days: number) => `${counted(days, "day", "days")}, from their package`,
  /** Their own: "15 days · package 30". */
  own: (days: number, packageDays: number) => `${counted(days, "day", "days")} · package ${String(packageDays)}`,
  range: (least: number, most: number) => `Between ${String(least)} and ${String(most)} days, or empty.`,
  errors: {
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
