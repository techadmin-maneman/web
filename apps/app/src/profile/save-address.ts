// Saving the client's address, from Profile and from a booking, and putting the one before back.

import type { Undo } from "@maneman/ui/say";
import { isRefused } from "@maneman/ui/useLoad";
import { api, sessionNow, type Address } from "../api.ts";
import { booking, profile } from "../content.ts";

/** What stands after a save; or why it is not the one sent: the API's code, or `unread` where nobody can say. */
type SaveEnd = { readonly isAnswered: boolean } & (
  { readonly saved: Address } | { readonly saved: null; readonly why: string }
);

const isSame = (a: Address, b: Address): boolean =>
  (Object.keys(b) as (keyof Address)[]).every((part) => (a[part] ?? "").trim() === (b[part] ?? "").trim());

/** Sends it and, where its answer is lost, reads what is stored: it may have been kept before what failed. */
export async function saveAddress(address: Address, sessionToken: string): Promise<SaveEnd> {
  const answer = await api.saveAddress({
    ...address,
    flat: address.flat?.trim() ?? "",
    line2: address.line2?.trim() === "" ? null : address.line2,
    access_notes: address.access_notes?.trim() === "" ? null : address.access_notes,
    session_token: sessionToken,
  });
  if (answer.ok) return { isAnswered: true, saved: answer.body };
  if (isRefused(answer.status)) return { isAnswered: true, saved: null, why: answer.code };
  const now = await api.profile();
  if (!now.ok) return { isAnswered: false, saved: null, why: "unread" };
  const stored = now.body.address;
  if (stored !== null && isSame(stored, address)) return { isAnswered: false, saved: stored };
  return { isAnswered: false, saved: null, why: "not_kept" };
}

/** Why it was not saved, in the form's words. */
export function whyNotSaved(why: string, address: Address): string {
  if (why === "not_served") return profile.form.notServed(address.pincode.trim());
  if (why === "visit_booked") return profile.form.visitBooked;
  return why === "unread" ? booking.notChecked : profile.change.failed;
}

/**
 * Puts back the address `before`, but not over one newer than `saved`, given since on another phone or to ops. It is of
 * whoever is signed in as it is made: once another window has signed them out, nothing is written and nothing is said.
 */
export function putAddressBack(before: Address, saved: Address, onSaved: (address: Address) => void): Undo {
  const mine = sessionNow();
  const isTheirs = () => mine !== null && sessionNow() === mine;
  const undo: Undo = async () => {
    const again = (words: string) => ({ words, undo });
    const now = await api.profile();
    if (!isTheirs()) return null;
    if (!now.ok) return again(booking.notChecked);
    const stored = now.body.address;
    if (stored === null) return profile.change.tooLate;
    // One tried again may have landed.
    if (isSame(stored, before)) {
      onSaved(stored);
      return null;
    }
    if (!isSame(stored, saved)) return profile.change.tooLate;
    const end = await saveAddress(before, crypto.randomUUID());
    if (!isTheirs()) return null;
    if (end.saved === null) {
      const words = whyNotSaved(end.why, before);
      return end.why === "not_served" || end.why === "visit_booked" ? words : again(words);
    }
    onSaved(end.saved);
    return null;
  };
  return undo;
}
