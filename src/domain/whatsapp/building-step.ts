// The building step of the booking form inside WhatsApp (docs/decisions/0417-the-form-finds-the-building.md): Google's
// buildings for the address typed, to pick one from, so a visit booked there has Google's pin. A building picked names
// the address as the site's and the app's search does: its name and area, which the client then books with (ADR 0054:
// the name kept is the one the client kept). "It's not listed", or none found, keeps the address as typed.

import { areaOfSuggestion } from "@maneman/web-kit/address";
import { formLine } from "@maneman/web-kit/kept-whole";
import { FORM_WORDS } from "../../config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";

/** A building Google suggests, as the search gives it. */
export interface BuildingFound {
  readonly place_id: string;
  readonly primary: string;
  readonly secondary: string;
}

/**
 * Google's buildings for what was typed near a pincode, in the search's one billed session; null where it could not be
 * asked (Google down or refusing, or the number's day or the day's ceiling spent).
 */
export type FindBuildings = (
  typed: string,
  pincode: string,
  session: string,
) => Promise<readonly BuildingFound[] | null>;

/** The choice that keeps the address as typed. */
export const AS_TYPED = "typed";

/** The most of Google's buildings the step shows, "It's not listed" beneath them. */
const SHOWN = 4;

/** WhatsApp's longest name for a choice. */
const LONGEST_CHOICE = 30;

/** What was typed, as Google is asked for it: the building, then the area. */
export const typedForSearch = (typed: { readonly building: string; readonly locality: string }): string =>
  `${typed.building}, ${typed.locality}`;

/** Where a building is, as Google says it, but for the country every one of ours is in. */
const placeOf = (secondary: string): string => secondary.replace(/,\s*India$/i, "");

/** The step's choices: Google's first buildings, a name too long for WhatsApp cut and given whole beneath it. */
export function buildingChoices(found: readonly BuildingFound[], language: ChatLanguage) {
  const words = FORM_WORDS[language].building;
  const buildings = found.slice(0, SHOWN).map(({ place_id, primary, secondary }) => {
    const fits = primary.length <= LONGEST_CHOICE;
    return {
      id: place_id,
      title: fits ? primary : `${primary.slice(0, LONGEST_CHOICE - 1).trimEnd()}…`,
      description: formLine(fits ? placeOf(secondary) : `${primary}, ${placeOf(secondary)}`),
    };
  });
  return [...buildings, { id: AS_TYPED, title: words.notListed, description: formLine(words.asTyped) }];
}

/** Where the visit is, as the last screen names it and the booking keeps it. */
export interface Where {
  readonly building: string;
  readonly locality: string;
  /** Google's place, empty for an address kept as typed. */
  readonly place: string;
  /** The search's session, which placing the building closes; empty where none ran. */
  readonly session: string;
}

/** The address as typed, placed by its words. */
export const asTyped = (typed: { readonly building: string; readonly locality: string }): Where => ({
  building: typed.building,
  locality: typed.locality,
  place: "",
  session: "",
});

/**
 * The building picked, by Google's name for it and the area it gives, the area typed where it gives none; found again
 * in the search's session, so only a building the step offered places a visit. One the search no longer gives keeps
 * the address as typed. Where the search could not be asked again, the pick still places the visit, named as typed.
 */
export function wherePicked(
  typed: { readonly building: string; readonly locality: string },
  found: readonly BuildingFound[] | null,
  picked: { readonly place: string; readonly session: string },
): Where {
  if (found === null) return { ...asTyped(typed), place: picked.place, session: picked.session };
  const building = found.find((one) => one.place_id === picked.place);
  if (building === undefined) return asTyped(typed);
  return {
    building: building.primary,
    locality: areaOfSuggestion(building.primary, building.secondary) ?? typed.locality,
    place: building.place_id,
    session: picked.session,
  };
}

/** Where Book was pressed for: the building and area the last screen named, and the place picked, if any. */
export const whereBooked = (asked: Where & { readonly building: string; readonly locality: string }): Where =>
  asked.place === "" || asked.place === AS_TYPED
    ? asTyped(asked)
    : { building: asked.building, locality: asked.locality, place: asked.place, session: asked.session };
