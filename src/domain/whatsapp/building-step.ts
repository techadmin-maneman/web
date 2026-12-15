// The building step of the booking form inside WhatsApp (docs/decisions/0417-the-form-finds-the-building.md): Google's
// buildings for the address typed, to pick one from, so a visit booked there has Google's pin. The address keeps the
// words typed, Google's suggestions being shown and never kept (ADR 0054). "It's not listed", or none found, keeps the
// address as typed, placed by its words as before.

import { FORM_WORDS } from "../../config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";

/** A building Google suggests, as the search gives it. */
export interface BuildingFound {
  readonly place_id: string;
  readonly primary: string;
  readonly secondary: string;
}

/** Google's buildings for what was typed near a pincode, in the search's one billed session; none where it is down. */
export type FindBuildings = (typed: string, pincode: string, session: string) => Promise<readonly BuildingFound[]>;

/** The choice that keeps the address as typed. */
export const AS_TYPED = "typed";

/** The most of Google's buildings the step shows, "It's not listed" beneath them. */
const SHOWN = 4;

/** WhatsApp's longest name for a choice. */
const LONGEST_CHOICE = 30;

/** What was typed, as Google is asked for it: the building, then the area. */
export const typedForSearch = (typed: { readonly building: string; readonly locality: string }): string =>
  `${typed.building}, ${typed.locality}`;

/** The step's choices: Google's first buildings, a name too long for WhatsApp cut and given whole beneath it. */
export function buildingChoices(found: readonly BuildingFound[], language: ChatLanguage) {
  const words = FORM_WORDS[language].building;
  const buildings = found.slice(0, SHOWN).map(({ place_id, primary, secondary }) => {
    const fits = primary.length <= LONGEST_CHOICE;
    return {
      id: place_id,
      title: fits ? primary : `${primary.slice(0, LONGEST_CHOICE - 1).trimEnd()}…`,
      description: fits ? secondary : `${primary}, ${secondary}`,
    };
  });
  return [...buildings, { id: AS_TYPED, title: words.notListed, description: words.asTyped }];
}

/** Google's place for the visit, and the search's session that placing it closes; both empty for an address as typed. */
export interface PlacePicked {
  readonly place: string;
  readonly session: string;
}

export const NOT_PLACED: PlacePicked = { place: "", session: "" };

/** The building picked: its place in its session, or none for "It's not listed". */
export const placePicked = (picked: PlacePicked): PlacePicked => (picked.place === AS_TYPED ? NOT_PLACED : picked);
