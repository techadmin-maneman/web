// The console's words every screen may use: a refusal of access, an erased client, the loading and failure lines,
// and the site's booking page a launch sends people to.

import { unconfirmed } from "@maneman/ui/words";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { EnvironmentName } from "@rules/config/environments.ts";

/** The words of the shared parts (@maneman/ui/words), which every screen may use too. */
export {
  firstShown,
  LIST_TOOLS,
  CLOSE,
  changed,
  isChanged,
  EDITING,
  broken,
  states,
  tables,
  deleting,
  review,
  named,
} from "@maneman/ui/words";

/** The public site's booking page, which a launch alert sends people to, as apps/app/src/content.ts has it. */
export const BOOKING_URL: Readonly<Record<EnvironmentName, string>> = {
  local: "http://127.0.0.1:4321/book",
  staging: "https://staging.maneman.in/book",
  production: "https://maneman.in/book",
};

/** Said wherever something would otherwise ask for a call to them (docs/decisions/0413-leads-for-growth.md). */
export const ASKED_NOT = "Asked us not to contact them";

/** The API refused a call the person's access does not reach. */
export const NOT_PERMITTED = "Your access doesn’t include this. Ask an admin.";

/** No connection: the call never reached the API. */
export const OFFLINE = "You’re offline. Reconnect and try again.";

/** A change whose answer never came: it may have gone through, and the same change sent again is not made twice. */
export const UNCONFIRMED = unconfirmed("We couldn’t confirm that went through. Check before trying again.");

/** A file chosen that the browser could not read. */
export const FILE_UNREAD = "We couldn’t read this file. Choose it again.";

/** A figure's box, where what is typed is not one. */
export const WHOLE_NUMBER = "A whole number.";

/** A refusal with no words of its own. */
export const FAILED = "That didn’t work. Try again.";

const NOT_BACK = "It can’t be put back now.";
/** Why an Undo did not put back what was taken off, after the thing's name (../lib/put-back.ts). */
export const PUT_BACK = {
  not_found: NOT_BACK,
  not_changeable: NOT_BACK,
  not_permitted: NOT_PERMITTED,
  offline: OFFLINE,
  // A second try is safe, as one that is back already stays as it is.
  unconfirmed: "We couldn’t confirm that went through.",
  unknown: FAILED,
} as const;

/** The kinds of leave, as Frappe HR counts balances. */
export const LEAVE_KINDS = {
  label: "Type",
  names: { casual: "Casual", sick: "Sick", privilege: "Privilege", unpaid: "Unpaid" },
} as const;

/** What a box left empty says once its form is sent (@maneman/ui/useMissing). */
export const WAITING_FOR = {
  reason: "Write a reason",
  note: "Write a note",
  day: "Choose the day",
  days: "Choose the days",
} as const;

/** Razorpay not answering, wherever a payment, refund or link waits on it. */
export const RAZORPAY_DOWN = "Razorpay isn’t responding. Try again in a minute.";

/** Someone whose number is someone else's now. */
export const NO_NUMBER = "No number";

/** The same, for one who has given us no name. */
export const NO_NAME_OR_NUMBER = "No name or\u00a0number";

/** "2 visits": a technician's day on Today, and the free visits a client holds. */
export const visitCount = (count: number): string =>
  keptWhole(`${String(count)} ${Math.abs(count) === 1 ? "visit" : "visits"}`);

/** The money taken in, as Today and Payments head its figure. */
export const collectedLabel = (today: boolean): string => (today ? "Collected today" : "Collected");

/** Shown wherever a number would be, for a client erased since, whose number is gone. */
export const ERASED_MOBILE = "Erased client";
