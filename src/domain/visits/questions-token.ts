// The token the questions after a booking on the site are answered with
// (docs/decisions/0395-the-questions-once-booked.md): whose answers they are, signed. The booking proved the number, so
// the answers need no code; the token can do nothing else, and works for a day.

import { DAY_MS } from "../../lib/durations.ts";
import { standingRecord } from "../../lib/second-numbers.ts";
import { signToken, verifyToken, type SigningKeys } from "../../lib/signed-token.ts";

export const questionsToken = (keys: SigningKeys, personId: string, now: Date): Promise<string> =>
  signToken(keys, "hair_questions", personId, new Date(now.getTime() + DAY_MS));

/** Whose answers a token's are, a record merged since being the client's it was merged into; null for one that is not ours, or is over. */
export async function answererOf(db: D1Database, keys: SigningKeys, token: string, now: Date): Promise<string | null> {
  const personId = await verifyToken(keys, "hair_questions", token, now);
  return personId === null ? null : standingRecord(db, personId);
}
