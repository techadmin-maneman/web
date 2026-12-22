// Above On hand, the redesign's figures alone (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md):
// the items to reorder at any place, the kits short for their technicians' visits already allotted, and,
// for those who may read unit costs, the stock's value at cost.

import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import type { Loaded } from "@maneman/ui/useLoad";
import { roundRupees } from "@maneman/web-kit/money";
import type { StockDemand } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { valueOf, type Kept } from "./kept-stock.ts";
import type { Costs } from "./useCosts.ts";
import { NoValue } from "@maneman/ui/NoValue";

/** The stock's value at cost, over every place within reach. */
function StockValue({ kept, costs }: { kept: readonly Kept[]; costs: Costs }) {
  const { value: label, unread, atCost } = copy.figures;
  if (costs === "failed") return <StatTile label={label} value={<NoValue />} note={unread} />;
  const value = costs === null || costs === "unread" ? null : roundRupees(valueOf(kept, costs.at));
  return <StatTile label={label} value={value} note={atCost} />;
}

export function StockFigures(props: { kept: readonly Kept[]; costs: Costs; demand: Loaded<StockDemand> }) {
  const { kept, costs, demand } = props;
  const reorder = new Set(kept.flatMap(({ item, state }) => (state === null ? [] : [item.code]))).size;
  const kits =
    demand.state === "loaded"
      ? [...new Map(demand.value.kits_short.map((kit) => [kit.technician_id, kit.technician])).values()]
      : null;
  return (
    <StatTiles>
      <StatTile label={copy.figures.reorder} value={reorder} tone={reorder > 0 ? "warning" : "plain"} note="" />
      {demand.state === "failed" ? (
        <StatTile label={copy.figures.kitsShort} value={<NoValue />} note={copy.figures.unreadKits} />
      ) : (
        <StatTile
          label={copy.figures.kitsShort}
          value={kits?.length ?? null}
          tone={kits !== null && kits.length > 0 ? "warning" : "plain"}
          note={kits?.[0] === undefined ? "" : copy.figures.kitsNamed(kits[0], kits.length - 1)}
        />
      )}
      {costs !== null && <StockValue kept={kept} costs={costs} />}
    </StatTiles>
  );
}
