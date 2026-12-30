// The form a member of staff saves an address a client gives them with, which the app's own save follows
// (docs/decisions/0092-task-owners.md).

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { FAILED } from "./common.ts";

export const givenAddress = {
  open: "Add an address",
  change: "Replace address",
  title: "Address given by phone",
  building: {
    label: "Building",
    unavailable: "Search unavailable. Type the address.",
    found: (count: number) => keptWhole(count === 1 ? "1 building found" : `${String(count)} buildings found`),
    // Google asks for their name against suggestions shown without a map.
    attribution: "Google Maps",
  },
  flat: "Flat or house number",
  floor: "Floor (optional)",
  tower: "Tower or block (optional)",
  line1: "Building, society or street",
  line2: "Street (optional)",
  landmark: "Landmark (optional)",
  locality: "Sector or area",
  city: "City",
  pincode: "Pincode",
  accessNotes: "Access notes (optional)",
  invalid: "Add the flat, building or street, area, city and a 6-digit pincode.",
  /** Under each box left out. */
  missing: {
    flat: "Enter the flat or house number.",
    line1: "Enter the building, society or street.",
    locality: "Enter the sector or area.",
    city: "Enter the city.",
    pincode: "Enter a 6-digit pincode.",
  },
  save: "Save address",
  saving: "Saving…",
  saved: "Address saved.",
  failed: FAILED,
  /** In place of Book a visit's days: a part missing, to someone who may not save one; and a pincode we do not come to. */
  incomplete: "Their address isn’t complete.",
  notServed: (pincode: string) => keptWhole(`We don’t come to ${pincode} yet.`),
};
