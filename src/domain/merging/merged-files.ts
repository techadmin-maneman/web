// The files two records of one client leave over once they are one (docs/decisions/0397-merging-two-clients.md): the
// referral card of the one let go, whose invites show the kept client's, or either's where their last word on cards is
// no; and a try-on's, as a client keeps one. Deleted after the merge, and again by the hourly pass (./late-rows.ts),
// which finds whatever was left.

import type { Pair } from "../clients/merged-people.ts";
import { revokeCardLeft, revokeUnconsentedCard } from "../referrals/referral-cards.ts";
import { letMergedLooksGo } from "../try-on/kept-try-ons.ts";

export type FilesEnv = Pick<Env, "DB" | "RESULTS" | "CLIENT_PHOTOS" | "REFERRAL_CARDS">;

export async function letMergedFilesGo(env: FilesEnv, { kept, merged }: Pair, now: Date): Promise<void> {
  await revokeCardLeft(env.DB, env.REFERRAL_CARDS, merged, now);
  await revokeUnconsentedCard(env.DB, env.REFERRAL_CARDS, kept, now);
  await letMergedLooksGo(env, kept);
}
