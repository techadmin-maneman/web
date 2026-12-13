// Two records of one client, made up, and the one merged into the other as Care do it (src/domain/merging/merge.ts);
// and a change of number, asked for and confirmed as ops do it (src/routes/ops/profile.ts).

import { env } from "cloudflare:workers";
import { chatsFollowNumber } from "../../../src/domain/care/automatic-messages.ts";
import { decideNumberChange } from "../../../src/domain/clients/number-change.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { NOW } from "../helpers.ts";

/** The record kept, and the number it signs in with. */
export const KEPT = "11111111-1111-4111-8111-111111111111";
export const FIRST = "+919876511111";
/** The record merged into it, and the number that goes on being theirs. */
export const MERGED = "11111111-1111-4111-8111-111111111112";
export const SECOND = "+919876522222";

export async function twoRecords(): Promise<void> {
  await aPerson({ id: KEPT, name: "Arjun Mehta", mobile_e164: FIRST });
  await aPerson({ id: MERGED, name: "Arjun M", mobile_e164: SECOND });
}

/** Merges the one into the other: "merged", or "gone". */
export const merge = (kept = KEPT, merged = MERGED, now = NOW) =>
  mergeClients(env.DB, {
    kept,
    merged,
    actor: { kind: "staff", id: "asha@maneman.test" },
    requestId: "merge",
    now,
  });

/** A change to the number `to` that the person asked for, waiting for ops. */
export const askToChange = (id: string, personId: string, to: string, at = NOW) =>
  writeRow(
    "number_change_requests",
    { id, person_id: personId, new_mobile_e164: to, state: "awaiting_ops", created_at: at.toISOString() },
    {},
  );

export const confirmChange = (id: string, now = NOW) =>
  decideNumberChange(env.DB, {
    id,
    decision: "confirm",
    staff: "asha@maneman.test",
    reason: null,
    audit: {
      surface: "ops",
      actor: { kind: "staff", id: "asha@maneman.test" },
      action: "number_change.decide",
      requestId: null,
    },
    alongside: (change) => chatsFollowNumber(env.DB, change, now),
    now,
  });

export const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
