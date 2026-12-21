// GST arithmetic, in paise, and what each visit is taxed under (docs/decisions/0415-gst-by-what-is-sold.md). The rate is
// always the one a price was sold at: there is no default, so nothing is split at a rate nobody recorded.

import type { VisitType } from "./visit-types.ts";

/**
 * The code each visit's Books item carries once GST is on: a hair patch sold and fitted, on one line, is goods, by its
 * HSN code; a service visit and a consultation are a service, by their SAC.
 */
export const GST_CODES: Readonly<Record<VisitType, string>> = {
  first_fit: "67042090",
  replacement: "67042090",
  service: "999721",
  consultation: "999721",
};

/**
 * An add-on, such as dye, on a line of its own on every visit, first fits and replacements too: a service, by its SAC,
 * at 5% unless ops price it at another rate; the one place that rate is held while the CA has still to confirm it
 * (docs/decisions/0431-add-ons.md).
 */
export const ADD_ON_GST = { code: "999721", percent: 5 } as const;

/** The part of a GST-inclusive amount before GST. */
export function exGst(amount: number, percent: number): number {
  return Math.round((amount * 100) / (100 + percent));
}

/** An ex-GST amount with GST added. */
export function withGst(amountExGst: number, percent: number): number {
  return Math.round((amountExGst * (100 + percent)) / 100);
}

/**
 * Mane Man's GST registration, as Books' customers, invoices and items carry it. Set in BOOKS_GSTIN and BOOKS_GST_STATE
 * (src/config/settings.ts).
 */
export interface GstRegistration {
  /** Null while GST is off in Books, which then refuses a place of supply or of contact, so none is sent. */
  readonly gstin: string | null;
  /** The GST code of the state registered in, e.g. HR: the place of supply of a client whose city we do not know. */
  readonly stateCode: string | null;
}

/** GST off in Books, and wherever Books is not Zoho's. */
export const NO_GST: GstRegistration = { gstin: null, stateCode: null };

/** The GST rates a supplier may charge, in percent. */
export const GST_RATES: readonly number[] = [0, 5, 18, 40];

/** The GST in an ex-GST amount, rounded to the paisa. */
export const gstOn = (amountExGst: number, percent: number): number => Math.round((amountExGst * percent) / 100);

/** Each state's GST code by the two digits its GSTINs start with, as Books names a place of supply. */
const STATE_OF_GSTIN: Readonly<Record<string, string>> = {
  "01": "JK",
  "02": "HP",
  "03": "PB",
  "04": "CH",
  "05": "UK",
  "06": "HR",
  "07": "DL",
  "08": "RJ",
  "09": "UP",
  "10": "BR",
  "11": "SK",
  "12": "AR",
  "13": "NL",
  "14": "MN",
  "15": "MZ",
  "16": "TR",
  "17": "ML",
  "18": "AS",
  "19": "WB",
  "20": "JH",
  "21": "OD",
  "22": "CG",
  "23": "MP",
  "24": "GJ",
  "26": "DN",
  "27": "MH",
  "29": "KA",
  "30": "GA",
  "31": "LD",
  "32": "KL",
  "33": "TN",
  "34": "PY",
  "35": "AN",
  "36": "TS",
  "37": "AD",
  "38": "LA",
};

/** The state a GSTIN is registered in, e.g. DL; null for digits no state has. */
export const stateOfGstin = (gstin: string): string | null => STATE_OF_GSTIN[gstin.slice(0, 2)] ?? null;

/** Two digits of state, the ten of a PAN, an entity number, Z and a check character, e.g. 06AAACM1234A1Z5. */
export const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** A state's GST code, as Books names a place of supply, e.g. HR. */
export const STATE_CODE_FORMAT = /^[A-Z]{2}$/;

/**
 * The GST code Books is given as a place of supply or of contact: the state of the client's city (its row in cities,
 * docs/decisions/0198-cities-as-data.md), else the state registered in, where no city or state is known. Null while
 * GST is off.
 */
export function placeOfSupply(cityState: string | null, registration: GstRegistration): string | null {
  if (registration.gstin === null) return null;
  return cityState ?? registration.stateCode;
}
