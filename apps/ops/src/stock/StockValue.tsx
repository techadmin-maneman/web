// Above On hand, for those who may read unit costs: the stock's value at cost, over every place within reach.

import { NoValue } from "@maneman/ui/NoValue";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { roundRupees } from "@maneman/web-kit/money";
import { stock as copy } from "../content/stock.ts";
import { valueOf, type Kept } from "./kept-stock.ts";
import type { Costs } from "./useCosts.ts";

function Value({ kept, costs }: { kept: readonly Kept[]; costs: Costs }) {
  const { value: label, unread, atCost } = copy.figures;
  if (costs === "failed") return <StatTile label={label} value={<NoValue />} note={unread} />;
  const value = costs === null || costs === "unread" ? null : roundRupees(valueOf(kept, costs.at));
  return <StatTile label={label} value={value} note={atCost} />;
}

export const StockValue = (props: { kept: readonly Kept[]; costs: Costs }) => (
  <StatTiles>
    <Value {...props} />
  </StatTiles>
);
