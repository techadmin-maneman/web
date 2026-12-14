// The hair patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): how long each type
// lasts, and when Care call before it ends. The types are src/config/patch-kinds.ts's.

import type { PatchKind } from "../config/patch-kinds.ts";
import { addDays, addMonths } from "../lib/india-time.ts";

/** A month, "2026-09". */
export const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

/** How many months each type is worn, as our own are; none is said for one nobody can name. */
const MONTHS_WORN: Readonly<Partial<Record<PatchKind, number>>> = { french_lace: 6, mono: 8, silk: 6, skin: 4 };

/** Care's call comes this many days before the month a patch ends in. */
export const PATCH_CALL_DAYS = 28;

/** The month a patch ends, "2027-03", from its type and the month it was fitted; null where either is not known. */
export function endsMonth(kind: PatchKind, fittedMonth: string | null): string | null {
  const months = MONTHS_WORN[kind];
  return months === undefined || fittedMonth === null ? null : addMonths(fittedMonth, months);
}

/** India's day Care call about a patch that ends in a month: "2027-02-01" for March 2027. */
export const callDay = (endsIn: string): string => addDays(`${endsIn}-01`, -PATCH_CALL_DAYS);

/** The last month a patch can end in for its call to be due on a day. */
export const endsForCallOn = (day: string): string => addDays(day, PATCH_CALL_DAYS).slice(0, 7);
