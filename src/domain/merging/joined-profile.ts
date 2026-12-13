// The hair profile of a client whose two records become one (docs/decisions/0397-merging-two-clients.md). The latest
// version is the profile, so the client's own answers on the one record, which hold no measurement, would stand in for
// what was measured on the other. A version of the two together is written after both: what was measured, its blanks
// filled from the other record, the client's words there too. It is recorded as the client's, so what was measured keeps
// its date; and where both latest are ours, the later stands whole, as it does for a client measured again.

import type { Pair } from "../clients/merged-people.ts";
import { FIT_COLUMNS, insertVersion, latestProfile, type HairProfile, type History } from "../clients/hair-profiles.ts";

/** Whether the latest version is the client's own, and not what was measured itself. */
const isTheirs = (profile: HairProfile): boolean => profile.measured_at !== profile.recorded_at;

/** What was measured, the later where both were; else the later of the two. */
function ordered(one: HairProfile, other: HairProfile): readonly [HairProfile, HairProfile] {
  const later = (a: string | null, b: string | null) => (a ?? "") > (b ?? "");
  const first =
    one.measured_at === other.measured_at
      ? later(one.recorded_at, other.recorded_at)
      : later(one.measured_at, other.measured_at);
  return first ? [one, other] : [other, one];
}

/** The history of the two: what was said of remedies stays with its transplant's year. */
function historyOf(base: History | null, other: History | null): History | null {
  if (base === null || other === null) return base ?? other;
  const told = base.remedies.length > 0 ? base : other;
  return {
    remedies: told.remedies,
    transplant_year: told.transplant_year,
    skin_and_allergies: base.skin_and_allergies ?? other.skin_and_allergies,
  };
}

/** What a version says, to tell whether another says the same. */
const saidBy = (profile: Pick<HairProfile, "fit" | "history">): string =>
  JSON.stringify([FIT_COLUMNS.map((column) => profile.fit[column]), historyOf(profile.history, null)]);

/** The version of the two together, to follow their rows in the merge's batch; none where the latest says it all. */
export async function joinedProfile(db: D1Database, { kept, merged }: Pair, now: Date): Promise<D1PreparedStatement[]> {
  const [ours, theirs] = await Promise.all([latestProfile(db, kept), latestProfile(db, merged)]);
  if (ours === null || theirs === null || !(isTheirs(ours) || isTheirs(theirs))) return [];
  const [base, other] = ordered(ours, theirs);
  const filled = FIT_COLUMNS.map((column) => [column, base.fit[column] ?? other.fit[column]]);
  const joined = {
    fit: { ...base.fit, ...(Object.fromEntries(filled) as Partial<HairProfile["fit"]>) },
    history: historyOf(base.history, other.history),
  };
  const latest = ours.recorded_at > theirs.recorded_at ? ours : theirs;
  if (saidBy(joined) === saidBy(latest)) return [];
  const at = new Date(Math.max(now.getTime(), Date.parse(latest.recorded_at) + 1));
  const version = { id: crypto.randomUUID(), personId: kept, recordedBy: "client" as const, ...joined, now: at };
  return [insertVersion(db, version, latest.id)];
}
