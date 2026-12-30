// The address a visit is booked at, asked of it the same way by the client app and the console: a whole one, given
// before any day is chosen (docs/decisions/0079-an-address-before-a-slot.md), in a pincode we come to.

import type { VisitType } from "../../config/visit-types.ts";
import { isFullAddress } from "../../policy/booking.ts";
import type { currentAddress } from "../clients/profile.ts";
import { isServed, takesNewClients } from "../clients/service-area.ts";

type Address = Awaited<ReturnType<typeof currentAddress>>;

/** Where the visit would be fitted, as a refusal of it says: no address yet, or one we do not come to; null for one we do. */
export type AddressRefusal = "address_required" | "not_served" | null;

/** Whether a visit of this kind is booked at the address's pincode: a paused one takes no new consultation (ADR 0221). */
export async function servedFor(db: D1Database, address: Address, type: VisitType, now: Date): Promise<boolean> {
  if (!isFullAddress(address)) return false;
  return type === "consultation" ? takesNewClients(db, address.pincode, now) : isServed(db, address.pincode);
}

/** The refusal the address gives a visit: none given yet, or one we do not come to; null for one we come to. */
export async function addressRefusal(
  db: D1Database,
  address: Address,
  type: VisitType,
  now: Date,
): Promise<AddressRefusal> {
  if (!isFullAddress(address)) return "address_required";
  return (await servedFor(db, address, type, now)) ? null : "not_served";
}
