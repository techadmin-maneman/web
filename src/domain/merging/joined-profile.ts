// The hair profile of a client whose two records become one (docs/decisions/0397-merging-two-clients.md). The latest
// version is the profile, so the client's own answers on the one record, which hold no measurement, would stand in for
// what was measured on the other. A version of the two together is written after both: what was measured, its blanks
// filled from the other record, and the history as both tell it. It is recorded as the client's, so what was measured
// keeps its date. Where both latest are ours, the later measurement stands whole, as for a client measured again, and
// the version is that of whoever merged them.

import { SKIN_AND_ALLERGIES_MAX } from "../../policy/hair-profile.ts";
import type { Pair } from "../clients/merged-people.ts";
import { FIT_COLUMNS, insertVersion, latestProfile, type HairProfile, type History } from "../clients/hair-profiles.ts";
import type { Written } from "../platform/audit.ts";

/** Whether the latest version is the client's own, and not what was measured itself. */
const isTheirs = (profile: HairProfile): boolean => profile.measured_at !== profile.recorded_at;

const isLater = (a: string | null, b: string | null): boolean => (a ?? "") > (b ?? "");

/** What was measured, the later where both were; else the later of the two. */
function ordered(one: HairProfile, other: HairProfile): readonly [HairProfile, HairProfile] {
  const first =
    one.measured_at === other.measured_at
      ? isLater(one.recorded_at, other.recorded_at)
      : isLater(one.measured_at, other.measured_at);
  return first ? [one, other] : [other, one];
}

/** "None", typed where there is nothing to say. */
const NOTHING_TO_SAY = /^(none|nothing|no|nil|na|n\/a)\.?$/i;

/** What is said of skin and allergies, the latest first: both where they differ, and no "None" beside an answer. */
function skinOf(told: readonly History[]): string | null {
  const said = told.map((history) => history.skin_and_allergies).filter((words) => words !== null);
  const named = said.filter((words) => !NOTHING_TO_SAY.test(words));
  const [one, other] = named.length > 0 ? named : said.slice(0, 1);
  if (one === undefined || other === undefined || one.toLowerCase() === other.toLowerCase()) return one ?? null;
  const both = `${one}; ${other}`;
  return both.length <= SKIN_AND_ALLERGIES_MAX ? both : `${both.slice(0, SKIN_AND_ALLERGIES_MAX - 1).toWellFormed()}…`;
}

/**
 * The history as both tell it, the latest first: each was told without the other in view, so neither says that a remedy
 * was not tried, or that there is no allergy.
 */
function historyOf(latest: HairProfile, earlier: HairProfile): History | null {
  const told = [latest.history, earlier.history].filter((history) => history !== null);
  if (told.length === 0) return null;
  const tried = [...new Set(told.flatMap((history) => history.remedies))];
  return {
    remedies: tried.length > 1 ? tried.filter((remedy) => remedy !== "none") : tried,
    transplant_year: told.find((history) => history.transplant_year !== null)?.transplant_year ?? null,
    skin_and_allergies: skinOf(told),
  };
}

/** What was measured, its blanks filled from the other; the later as it is where both are ours. */
function fitOf(one: HairProfile, other: HairProfile): HairProfile["fit"] {
  const [base, second] = ordered(one, other);
  if (!isTheirs(base) && !isTheirs(second)) return base.fit;
  const filled = FIT_COLUMNS.map((column) => [column, base.fit[column] ?? second.fit[column]]);
  return { ...base.fit, ...(Object.fromEntries(filled) as Partial<HairProfile["fit"]>) };
}

/** What a version says, to tell whether another says the same. */
const saidBy = ({ fit, history }: Pick<HairProfile, "fit" | "history">): string =>
  JSON.stringify([
    FIT_COLUMNS.map((column) => fit[column]),
    history?.remedies ?? [],
    history?.transplant_year ?? null,
    history?.skin_and_allergies ?? null,
  ]);

/**
 * The version of the two together, to follow their rows in the merge's batch; none where the latest says it all. Dated
 * the moment after the later of them, so a day beside it is still the day it was said or measured.
 */
export async function joinedProfile(
  db: D1Database,
  { kept, merged, actor }: Pair & Written,
): Promise<D1PreparedStatement[]> {
  const [ours, theirs] = await Promise.all([latestProfile(db, kept), latestProfile(db, merged)]);
  if (ours === null || theirs === null) return [];
  const [latest, earlier] = isLater(ours.recorded_at, theirs.recorded_at) ? [ours, theirs] : [theirs, ours];
  const joined = { fit: fitOf(ours, theirs), history: historyOf(latest, earlier) };
  if (saidBy(joined) === saidBy(latest)) return [];
  const recordedBy = isTheirs(ours) || isTheirs(theirs) ? "client" : { staff: actor.id };
  const now = new Date(Date.parse(latest.recorded_at) + 1);
  return [insertVersion(db, { id: crypto.randomUUID(), personId: kept, recordedBy, ...joined, now }, latest.id)];
}
