// Where the consents a client switches in the app stand, as its switches show them (GET /api/profile).

import type { ConsentPurpose } from "../../policy/consents.ts";
import { waitsForALaunch } from "../booking/city-waitlist.ts";
import { standingConsentsOf, type ConsentState } from "../clients/profile.ts";
import { hearsOfTheirOwn } from "./own-visit-messages.ts";

/**
 * What the app's switches show: a WhatsApp one is on, with no date, for whoever is messaged without having answered it
 * (docs/decisions/0479-told-of-their-own-visit.md), so that one tap stops it.
 */
export async function consentsOf(db: D1Database, personId: string): Promise<ConsentState[]> {
  const [records, whatsapp_visits, whatsapp_launches] = await Promise.all([
    standingConsentsOf(db, personId),
    hearsOfTheirOwn(db, personId),
    waitsForALaunch(db, personId),
  ]);
  const unasked: Partial<Record<ConsentPurpose, boolean>> = { whatsapp_visits, whatsapp_launches };
  return records.map(({ purpose, granted, since }) => ({
    purpose,
    granted: since === null ? granted || unasked[purpose] === true : granted,
    since,
  }));
}
