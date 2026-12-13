// Two records of one client, made up, and the one merged into the other as Care do it (src/domain/merging/merge.ts).

import { env } from "cloudflare:workers";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { aPerson } from "../fixtures/index.ts";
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

export const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
