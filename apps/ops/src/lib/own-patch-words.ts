// Another brand's hair patch as Leads and Clients list it: whose it is, and its type with when it is due to be replaced.

import { listDate, shortMonth } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { PATCH_NAMES, type PatchKind } from "@rules/config/patch-kinds.ts";
import { ownPatchList as copy } from "../content/own-patch-list.ts";

interface Listed {
  readonly brand: string | null;
  readonly kind: PatchKind;
  readonly ends_month: string | null;
}

export const brandWords = ({ brand }: Pick<Listed, "brand">): string => brand ?? copy.brandNotKnown;

/** "Essential, replace due Feb 2027", or the type alone where nobody can say when. */
export const kindWords = ({ kind, ends_month: ends }: Omit<Listed, "brand">): string =>
  ends === null ? PATCH_NAMES[kind] : copy.kindEnds(PATCH_NAMES[kind], shortMonth(ends));

/** A day gone by: "8 Nov", with its year where that is not this one. */
export const dayGone = (day: string, today: string): string => keptWhole(listDate(day, Number(today.slice(0, 4))));
