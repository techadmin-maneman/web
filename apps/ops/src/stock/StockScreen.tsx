// Stock (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md), a view at a time: what to send or
// order for the visits booked (docs/decisions/0451-what-to-send-or-order.md), what each place holds of each item and
// which is low, what expires, the movements, the labels and, for national managers, the places. A place holds the sum
// of its movements; a job's use comes out of its technician's kit. Low raises one alert (src/domain/inventory/stock.ts),
// so Tasks has no group for it.

import { Toast } from "@maneman/ui/Toast";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { Suspense, useState } from "react";
import { go } from "@maneman/ui/router";
import type { Stock } from "../api.ts";
import { STOCK_VIEWS, stockPath, type StockView as StockTab } from "../route.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { withoutTools } from "./holdings.ts";
import { Movements } from "./Movements.tsx";
import { RecordMovement } from "./RecordMovement.tsx";
import { UploadMovements } from "./UploadMovements.tsx";
import type { LabelsFor } from "./Labels.tsx";
import { OnHand, OnHandSwitch } from "./OnHand.tsx";
import { keptIn, type StockView } from "./kept-stock.ts";
import { StockFigures } from "./StockFigures.tsx";
import { useLoad } from "@maneman/ui/useLoad";
import { stockApi } from "./stock-api.ts";
import styles from "./stock.module.css";
import { ToSend } from "./ToSend.tsx";
import { useCosts } from "./useCosts.ts";
import { useStock } from "./useStock.ts";
import { mayOpenView } from "./views.ts";
import { PageActions } from "../frame/PageHead.tsx";

/** The places, read only by national managers, so the panel loads only for them. */
const PlacesPanel = lazyScreen(() => import("./PlacesPanel.tsx").then((module) => module.PlacesPanel));

/** The lots that expire soon, and what the weeks ahead use, each loaded when shown. */
const Expiring = lazyScreen(() => import("./Expiring.tsx").then((module) => module.Expiring));
const Demand = lazyScreen(() => import("./Demand.tsx").then((module) => module.Demand));

/** The labels of pieces and lots, loaded for those who may print them. */
const Labels = lazyScreen(() => import("./Labels.tsx").then((module) => module.Labels));

/** What is on its way, which loads only while something is. */
const InTransit = lazyScreen(() => import("./InTransit.tsx").then((module) => module.InTransit));

/** What is held, by item or by place, and what is wanted and on its way. */
function OnHandView(props: { stock: Stock; onChanged: (next: Stock) => void; onSaid: (words: string) => void }) {
  const stock = withoutTools(props.stock);
  const [by, setBy] = useState<StockView>("item");
  const costs = useCosts();
  const kept = keptIn(stock);
  // One read of the weeks ahead, for the figures and the table both.
  const [demand, retryDemand] = useLoad(stockApi.demand);
  return (
    <>
      <StockFigures kept={kept} costs={costs} demand={demand} />
      {kept.length > 0 && <OnHandSwitch kept={kept} view={by} onView={setBy} />}
      <OnHand {...{ stock, kept, by, costs }} />
      <Suspense fallback={<PanelLoading />}>
        <Demand stock={stock} loaded={demand} retry={retryDemand} />
      </Suspense>
      {stock.in_transit.length > 0 && (
        <Suspense fallback={<PanelLoading />}>
          <InTransit stock={props.stock} onChanged={props.onChanged} onSaid={props.onSaid} />
        </Suspense>
      )}
    </>
  );
}

/**
 * Recording a movement, or a file of them, from the page's head: a hair system's delivery answers where its labels
 * are; a file holds no hair system. Neither takes a tool, which is sent and moved from Tools.
 */
function RecordFromHead(props: { stock: Stock; onRecorded: (after: Stock, labels: LabelsFor | null) => void }) {
  const stock = withoutTools(props.stock);
  return (
    <PageActions>
      <UploadMovements
        stock={stock}
        onRecorded={(after) => {
          props.onRecorded(after, null);
        }}
      />
      <RecordMovement
        stock={stock}
        onRecorded={(after, recorded, close) => {
          const hairSystem = after.consumables.some((each) => each.code === recorded.code && each.hair_system);
          const labels = recorded.kind === "delivery" && hairSystem ? { code: recorded.code, place: "central" } : null;
          props.onRecorded(after, labels);
          if (labels !== null) close();
        }}
      />
    </PageActions>
  );
}

/**
 * Stock, at the view its address names (a tab of Inventory's own, ../frame/SectionGroups.tsx); To send for one the
 * person may not open.
 */
export function StockScreen({ view }: { view: StockTab }) {
  const { loaded, retry, current, setStock } = useStock();
  /** A hair system's delivery opens its labels at the warehouse, afresh each time. */
  const [labelsFor, setLabelsFor] = useState<{ readonly at: LabelsFor; readonly time: number } | null>(null);
  const access = useAccess();
  const [said, say] = useSaid();
  if (current === null) {
    return loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />;
  }
  const shown = mayOpenView(view, access.mayCall) ? view : STOCK_VIEWS[0];
  return (
    <>
      <RecordFromHead
        stock={current}
        onRecorded={(after, labels) => {
          setStock(after);
          if (labels === null) return;
          setLabelsFor({ at: labels, time: (labelsFor?.time ?? 0) + 1 });
          go(stockPath("labels"));
        }}
      />
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <div className={styles.screen}>
        {shown === "to-send" && <ToSend stock={current} onChanged={setStock} onSaid={say} />}
        {shown === "on-hand" && <OnHandView stock={current} onChanged={setStock} onSaid={say} />}
        {shown === "movements" && <Movements stock={current} />}
        <Suspense fallback={<PanelLoading />}>
          {shown === "expiring" && <Expiring stock={withoutTools(current)} onChanged={setStock} />}
          {shown === "labels" && (
            <Labels key={String(labelsFor?.time ?? 0)} stock={current} focus={labelsFor?.at ?? null} />
          )}
          {shown === "places" && <PlacesPanel stock={withoutTools(current)} onChanged={setStock} />}
        </Suspense>
      </div>
    </>
  );
}
