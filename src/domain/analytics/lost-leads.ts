// Why the leads lost in a week or a month were lost, Growth › Funnel's table (docs/decisions/0413-leads-for-growth.md):
// each reason with how many, and where they came from and are, the commonest first. A lead taken back since is not lost.
// Records marked as tests are left out.

import { CHANNELS, clientChannelSql, type ChannelCode } from "../../policy/channels.ts";
import { clientCityOf } from "../clients/places.ts";
import { leadLostReasons } from "../leads/lost-words.ts";
import type { ChannelBy } from "./acquisition.ts";

export interface LostFor {
  /** In words, as staff pick it. */
  readonly reason: string;
  readonly leads: number;
  readonly sources: readonly { readonly channel: ChannelCode; readonly leads: number }[];
  /** Null for those whose city we do not know, or who are in none of ours. */
  readonly cities: readonly { readonly city: string | null; readonly leads: number }[];
}

interface LostRow {
  readonly reason: string;
  readonly channel: string | null;
  readonly city: string | null;
}

/** Counts of things, the most first, then as they read. */
function counted<T extends string | null>(things: readonly T[]): (readonly [T, number])[] {
  const counts = new Map<T, number>();
  for (const thing of things) counts.set(thing, (counts.get(thing) ?? 0) + 1);
  return [...counts].sort((one, other) => other[1] - one[1] || (one[0] ?? "").localeCompare(other[0] ?? ""));
}

const known = (code: string | null): ChannelCode => CHANNELS.find((each) => each.code === code)?.code ?? "direct";

export async function lostLeads(
  db: D1Database,
  range: { readonly from: string; readonly to: string },
  { by, channel }: { readonly by: ChannelBy; readonly channel: ChannelCode | null },
): Promise<LostFor[]> {
  const [{ results }, { words }] = await Promise.all([
    db
      .prepare(
        `SELECT pa.lost_reason AS reason, ${by === "first" ? clientChannelSql("pa") : "pa.last_touch_channel"} AS channel,
           ${clientCityOf("p")} AS city
         FROM person_attribution pa JOIN people p ON p.id = pa.person_id
         WHERE p.test_record = 0 AND pa.lost_reason IS NOT NULL AND pa.lost_at >= ?1 AND pa.lost_at < ?2`,
      )
      .bind(range.from, range.to)
      .all<LostRow>(),
    leadLostReasons(db),
  ]);
  const rows = results
    .map((row) => ({ ...row, channel: known(row.channel), reason: words.get(row.reason) ?? row.reason }))
    .filter((row) => channel === null || row.channel === channel);
  return counted(rows.map(({ reason }) => reason)).map(([reason, leads]) => {
    const theirs = rows.filter((row) => row.reason === reason);
    return {
      reason,
      leads,
      sources: counted(theirs.map((row) => row.channel)).map(([code, n]) => ({ channel: code, leads: n })),
      cities: counted(theirs.map((row) => row.city)).map(([city, n]) => ({ city, leads: n })),
    };
  });
}
