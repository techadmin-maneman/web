// The year a person was born, on their page, and the age it makes them (docs/decisions/0422-one-profile-one-timeline.md).

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

export const birthYear = {
  title: "About them",
  label: "Birth year",
  /** "1984 · 42 years old" */
  withAge: (year: number, age: number) => `${String(year)} · ${String(age)} years old`,
  range: (first: number, last: number) => `Enter a year from ${String(first)} to ${String(last)}.`,
  errors: {
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
