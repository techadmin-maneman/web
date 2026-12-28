// A call on a person's Timeline, named in the page's address as "?call=...": the visit booked or moved on it leads to it.

import { keepAddress } from "@maneman/ui/page-address";
import { personPath } from "../route.ts";

const CALL = "call";

export const callPath = (personId: string, callId: string): string =>
  `${personPath(personId)}?${new URLSearchParams({ [CALL]: callId }).toString()}`;

/** The call the address asks for; null where it names none. */
export const callAsked = (): string | null => new URLSearchParams(window.location.search).get(CALL);

/** Takes the call out of the address once its drawer is closed, so the page drawn again does not open it again. */
export function forgetCall(): void {
  if (callAsked() !== null) keepAddress(window.location.pathname);
}
