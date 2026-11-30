// Where a member of staff's role is given, as the Staff page says it and as its boxes hold it.

import type { StaffPerson } from "../api.ts";
import { placePhrasing } from "../content.ts";

const copy = placePhrasing;

type Where = { readonly geography: "national" | "zone" | "city"; readonly place: string | null };

/** "National", "NCR zone" or "Delhi". */
export function placeWords(where: Where): string {
  if (where.geography === "national" || where.place === null) return copy.national;
  return where.geography === "zone" ? copy.zone(where.place) : where.place;
}

/** The place box's value: "national", "zone:NCR" or "city:Delhi". */
export function whereValue(where: Where): string {
  return where.place === null ? where.geography : `${where.geography}:${where.place}`;
}

export function whereOf(value: string): Where {
  const [geography = "", ...name] = value.split(":");
  const place = name.join(":");
  if (geography === "zone" || geography === "city") return { geography, place };
  return { geography: "national", place: null };
}

/** Whether an e-mail typed to add a person names someone already listed, who is changed from their record instead. */
export function alreadyListed(people: readonly StaffPerson[], typed: string): boolean {
  const email = typed.trim().toLowerCase();
  return people.some((each) => each.email === email);
}
