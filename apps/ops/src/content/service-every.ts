// How often a client is serviced, on their hair patch card (docs/decisions/0428-a-clients-own-service-interval.md).

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

export const serviceEvery = {
  label: "Service every",
  unit: "days",
  /** Following their package: "30 days, their package’s". */
  theirPackages: (days: number) => `${String(days)} days, their package’s`,
  /** Their own: "15 days · package 30". */
  own: (days: number, packageDays: number) => `${String(days)} days · package ${String(packageDays)}`,
  range: (least: number, most: number) =>
    `Between ${String(least)} and ${String(most)} days. Leave it empty to follow the package.`,
  errors: {
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
