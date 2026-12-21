// The lines "What each brought" (./Brought.tsx) draws at each level: channels opened down to their campaigns and ads,
// or every campaign or every ad in one list that sorts by a column, with the totals beneath. A line's path, its row's
// ID after those above it joined by ">", is what the people read asks for (docs/decisions/0426-the-marketing-page.md).

import { channelNamed } from "@rules/policy/channels.ts";
import { marketing as copy } from "../content/marketing.ts";
import { hasCampaigns, isPaid, nameOf, type Col, type Level, type Shown, type Total, type ViewId } from "./figures.ts";
import type { MarketingRow } from "./marketing-api.ts";

export interface Rows {
  readonly channels: readonly MarketingRow[];
  readonly money: boolean;
  readonly totals: Readonly<Record<Total["id"], Total>>;
}
export interface Line {
  readonly row: Shown;
  readonly name: string;
  readonly sub?: string | undefined;
  readonly level: number;
  /** Null for a total. */
  readonly path: string | null;
}
interface Asked {
  readonly view: ViewId;
  readonly level: Level;
  readonly open: readonly string[];
  readonly by: { readonly id: string; readonly down: boolean } | null;
  readonly cols: readonly Col[];
}

const channelName = (id: string): string => channelNamed(id);
const named = (row: MarketingRow) => nameOf(row, channelName);
const isAd = (row: MarketingRow) => row.kind === "ad";
/** Rows of people no ad matched have nothing to click. */
const clicked = (row: MarketingRow) => row.kind !== "unmatched";

/** Under its name at the opened level: what a row the read leaves unnamed is, an ad's ad set, a link's kind. */
function subOf(row: MarketingRow, channel: string): string | undefined {
  if (row.kind === "unmatched" && row.id === "unmatched") return copy.rows.unmatchedSub;
  if (row.kind === "unsplit") return copy.rows.unsplitSub;
  if (row.kind === "link") return copy.rows.link;
  if (isAd(row) && row.group !== null) return channel === "meta_ads" ? copy.rows.adSet(row.group) : row.group;
  return undefined;
}

interface Within {
  readonly open: readonly string[];
  readonly clicks: boolean;
  readonly above: string;
  readonly level: number;
}

function nest(rows: readonly MarketingRow[], within: Within): Line[] {
  const { open, clicks, above, level } = within;
  return rows
    .filter((row) => !clicks || clicked(row))
    .flatMap((row) => {
      const path = above === "" ? row.id : `${above}>${row.id}`;
      const line: Line = { row, name: named(row), sub: subOf(row, path.split(">")[0] ?? ""), level, path };
      const under = open.includes(path) ? nest(row.rows, { open, clicks, above: path, level: level + 1 }) : [];
      return [line, ...under];
    });
}

/** Every campaign, a channel's people no link matched among them, with its channel beneath. */
const campaigns = (channels: readonly MarketingRow[], clicks: boolean): Line[] =>
  channels
    .filter((c) => hasCampaigns(c) && (!clicks || isPaid(c)))
    .flatMap((c) =>
      c.rows
        .filter((row) => !clicks || clicked(row))
        .map((row) => ({ row, name: named(row), sub: named(c), level: 0, path: `${c.id}>${row.id}` })),
    );

/** Every ad, with its channel and campaign beneath; where a campaign has none, the campaign itself. */
function adsOf(c: MarketingRow, k: MarketingRow, clicks: boolean): Line[] {
  if (k.rows.length > 0)
    return k.rows.map((row) => ({
      row,
      name: named(row),
      sub: `${named(c)}, ${named(k)}`,
      level: 0,
      path: `${c.id}>${k.id}>${row.id}`,
    }));
  return clicks ? [] : [{ row: k, name: named(k), sub: named(c), level: 0, path: `${c.id}>${k.id}` }];
}
const ads = (channels: readonly MarketingRow[], clicks: boolean): Line[] =>
  channels.filter(isPaid).flatMap((c) => c.rows.flatMap((k) => adsOf(c, k, clicks)));

const totalLine = (total: Total): Line => ({ row: total, name: copy.totals[total.id], level: 0, path: null });

/** The total a level's list adds up to. */
function totalShown(asked: Pick<Asked, "view" | "level">): Total["id"] {
  if (asked.level === "ad" || asked.view === "ads") return "ads";
  return asked.level === "campaign" ? "listed" : "all";
}

export function linesOf(rows: Rows, asked: Asked) {
  const clicks = asked.view === "ads";
  const total = totalLine(rows.totals[totalShown(asked)]);
  if (asked.level === "open") {
    const paid = rows.channels.filter(isPaid);
    const others = clicks ? [] : rows.channels.filter((c) => !isPaid(c));
    return {
      top: nest(paid, { open: asked.open, clicks, above: "", level: 0 }),
      rest: nest(others, { open: asked.open, clicks, above: "", level: 0 }),
      flat: false,
      subtotal: clicks ? null : totalLine(rows.totals.ads),
      total,
    };
  }
  const lines = asked.level === "campaign" ? campaigns(rows.channels, clicks) : ads(rows.channels, clicks);
  const col = asked.cols.find((c) => c.id === asked.by?.id);
  if (col === undefined) return { top: lines, rest: [], flat: true, subtotal: null, total };
  const at = (line: Line) => col.of(line.row.now);
  const down = asked.by?.down === true ? 1 : -1;
  const sorted = [...lines].sort((x, y) => {
    const [m, n] = [at(x), at(y)];
    // Two lines with no figure are equal, so each keeps its listed place.
    if (m === null) return n === null ? 0 : 1;
    return n === null ? -1 : (n - m) * down;
  });
  return { top: sorted, rest: [], flat: true, subtotal: null, total };
}
