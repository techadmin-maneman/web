// What a save of a service's own price and length for an add-on sends (./AddOnVisits.tsx), each only where it changed. It
// is judged by the step as it opened and by what the step has sent since, never by the page read after a save: that may
// show a write whose answer was lost.

import { paiseFromRupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { addOnItem, type AddOnVisit } from "@rules/policy/add-ons.ts";
import { saveFresh, type Price, type PriceChange } from "../api.ts";
import { packagesCopy } from "../content/packages.ts";
import { settings } from "../content/settings.ts";
import { BOXES, type Box, type KeptPrice, type Typed } from "./PriceRow.tsx";
import { pricesApi } from "./prices-api.ts";

export const errors = { ...settings.services.errors, ...packagesCopy.errors, ...settings.services.addOns.errors };

export type Both = Typed & {
  readonly minutes: string;
  /** The service's own length as its box opened; null where it takes the add-on's. */
  readonly own: number | null;
};
type TypedBoth = Omit<Both, "own">;

/** A step that is open: the row as it was then, and what its saves have sent. */
export interface OpenStep {
  /** What its boxes opened with; null in the drawer that gives a service its first figures. */
  readonly was: Both | null;
  /** The service's own prices then, newest first. */
  readonly prices: readonly Price[];
  /** The price in force then, its own or the add-on's usual. */
  readonly price: Price | undefined;
  hasSentLength: boolean;
  /** The last price whose answer never came, so it may be kept. */
  lost: PriceChange | null;
  /** Another price has gone after a lost one: what stood before them is no longer what the API says was written over. */
  isMixed: boolean;
}

export const openStep = (at: Pick<OpenStep, "was" | "prices" | "price">): OpenStep => ({
  ...at,
  ...{ hasSentLength: false, lost: null, isMixed: false },
});

type Figures = Pick<PriceChange, "amount" | "gst_percent">;
const isSame = (a: Figures, b: Figures | undefined) => a.amount === b?.amount && a.gst_percent === b.gst_percent;

/** What a day's price was as the step opened. */
const heldOn = (step: OpenStep, day: string): Price | undefined =>
  step.prices.find((price) => price.valid_from <= day) ?? step.price;

/** The length to send, null to take the add-on's again; undefined for none. */
function lengthToSend(typed: TypedBoth, { was, hasSentLength }: OpenStep): number | null | undefined {
  const isAsOpened =
    was !== null && ![typed.minutes, was.minutes].includes("") && Number(typed.minutes) === Number(was.minutes);
  if (!isAsOpened) return Number(typed.minutes);
  return hasSentLength ? was.own : undefined;
}

/** The price to send, or null for none. Its boxes may open on a price to come: a length alone never brings that one forward. */
function priceToSend(typed: PriceChange, step: OpenStep): PriceChange | null {
  const { was, lost } = step;
  if (lost !== null && lost.valid_from === typed.valid_from && isSame(typed, lost)) return lost;
  const isAsOpened =
    was !== null &&
    was.rupees !== "" &&
    was.from === typed.valid_from &&
    isSame(typed, { amount: paiseFromRupees(was.rupees), gst_percent: Number(was.gst) });
  if (lost !== null) {
    // Typed back, the lost one's day is given what it held.
    const held = isAsOpened ? heldOn(step, lost.valid_from) : undefined;
    return held === undefined ? typed : { ...lost, amount: held.amount, gst_percent: held.gst_percent };
  }
  if (isAsOpened && step.hasSentLength) return null;
  // Only the one in force needs no sending: one to come may have been taken back since the page was read.
  const held = heldOn(step, typed.valid_from);
  return held === step.price && isSame(typed, held) ? null : typed;
}

/** Sends a price; one that was lost goes again under its own key, and is answered as it was. */
async function sendPrice(price: PriceChange, step: OpenStep) {
  const { lost } = step;
  const isAgain = price === lost || step.was === null;
  if (lost !== null && price !== lost) step.isMixed = true;
  const answer = await (isAgain ? pricesApi.setPrice(price) : saveFresh(() => pricesApi.setPrice(price)));
  if (!answer.ok && answer.code === "unconfirmed") step.lost = price;
  return answer;
}

type Refused = { readonly box: Box | "minutes"; readonly words: string };

/** The writes a typed price and length make on one service: why one was refused, or the price kept. */
export async function saveBoth(
  code: string,
  service: { readonly kind: AddOnVisit; readonly tier: string },
  typed: TypedBoth,
  step: OpenStep,
): Promise<{ readonly refused: Refused } | { readonly refused: null; readonly kept: KeptPrice | null }> {
  if (typed.rupees.trim() === "" || typed.gst.trim() === "") {
    const box = typed.rupees.trim() === "" ? "amount" : "gst_percent";
    return { refused: { box, words: errors[box] } };
  }
  // Before the length is sent: a price that is no number would be refused with the length already changed.
  const amount = paiseFromRupees(typed.rupees);
  if (Number.isNaN(amount)) return { refused: { box: "amount", words: errors.amount } };
  const { kind, tier } = service;
  const minutes = lengthToSend(typed, step);
  if (minutes !== undefined) {
    step.hasSentLength = true;
    const answer = await pricesApi.setAddOnVisitMinutes(code, kind, tier, minutes);
    if (!answer.ok) return { refused: { box: "minutes", words: errorText(errors, answer) } };
  }
  const price = priceToSend(
    {
      ...{ item: addOnItem(code, kind), tier, valid_from: typed.from },
      ...{ amount, gst_percent: Number(typed.gst) },
    },
    step,
  );
  if (price === null) return { refused: null, kept: null };
  const answer = await sendPrice(price, step);
  if (answer.ok) return { refused: null, kept: step.isMixed ? { price } : { price, replaced: answer.body.replaced } };
  const box = BOXES.find((each) => answer.fields.includes(each)) ?? "amount";
  return { refused: { box, words: errorText(errors, answer) } };
}
