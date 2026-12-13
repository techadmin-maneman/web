// What a row of a hair profile's version says (./HairProfile.tsx, ./HairHistory.tsx): a code in its words, a figure as
// written, or the gap where the version holds none.

import type { FigureName } from "@maneman/web-kit/hair-profile";
import type { HairProfileView } from "../api.ts";
import { clients } from "../content.ts";
import { isCode, listOf, type Code, type Row } from "./ProfileBoxes.tsx";

const copy = clients.profile;

/** The fit spec under the design's headings, in the order the technician's phone takes it. */
export const FIT_GROUPS = [
  { name: "hair", rows: ["norwood_stage", "colour", "grey_percent", "density_percent"] },
  { name: "base", rows: ["base_width_in", "base_length_in"] },
  { name: "product", rows: ["product", "attachment"] },
] as const satisfies readonly { readonly name: string; readonly rows: readonly (Code | FigureName)[] }[];

/** A code's words, or the gap where none was recorded. */
function wordsOf(field: Code, fit: HairProfileView["fit"]): string {
  const value = fit[field];
  if (value === null) return clients.unknown;
  if (field === "product") return fit.product_name ?? String(value);
  return listOf(field).find((option) => option.value === String(value))?.label ?? String(value);
}

const figureOf = (value: number | null): string => (value === null ? clients.unknown : String(value));

/** A row's value in a version, or the gap where it holds none. */
export function valueOf(row: Row, profile: HairProfileView | null): string {
  if (profile === null) return clients.unknown;
  const { fit, history } = profile;
  if (row === "remedies") {
    const remedies = (history?.remedies ?? []).map((remedy) => copy.remedies[remedy]).join(", ");
    return remedies === "" ? clients.unknown : remedies;
  }
  if (row === "transplant_year") return figureOf(history?.transplant_year ?? null);
  if (row === "skin_and_allergies") return history?.skin_and_allergies ?? clients.unknown;
  return isCode(row) ? wordsOf(row, fit) : figureOf(fit[row]);
}
