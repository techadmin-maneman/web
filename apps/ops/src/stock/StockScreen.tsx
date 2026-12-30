// Stock (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md), a view at a time: what to send or
// order (docs/decisions/0451-what-to-send-or-order.md), what each place holds, what expires, the movements, the labels
// and, for national managers, the places. A place holds the sum of its movements; a job's use comes out of its
// technician's kit. Low raises one alert (src/domain/inventory/stock.ts), so Tasks has no group for it.

import { VERBS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { Toast } from "@maneman/ui/Toast";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { Suspense, useState, type ComponentProps } from "react";
import { go } from "@maneman/ui/router";
import type { Stock } from "../api.ts";
import { STOCK_VIEWS, stockPath, type StockView as StockTab } from "../route.ts";
import { STOCK_VIEW_NAMES } from "../content/shell.ts";
import { stock as copy } from "../content/stock.ts";
import { stockToSend } from "../content/stock-to-send.ts";
import { useAccess, useAccessSettled } from "../lib/access.ts";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { useSaid } from "../lib/said.ts";
import { PanelLoading } from "@maneman/ui/States";
import { withoutTools } from "./holdings.ts";
import { Movements } from "./Movements.tsx";
import { KINDS } from "./movement-draft.ts";
import { RECORDING, RecordMovement } from "./RecordMovement.tsx";
import { UploadMovements } from "./UploadMovements.tsx";
import type { LabelsFor } from "./Labels.tsx";
import { OnHandView } from "./OnHandView.tsx";
import styles from "./stock.module.css";
import { ToSend } from "./ToSend.tsx";
import { useStock } from "./useStock.ts";
import { mayOpenView } from "./views.ts";
import { PageActions } from "../frame/PageHead.tsx";

/** The places, read only by national managers, so the panel loads only for them. */
const PlacesPanel = lazyScreen(() => import("./PlacesPanel.tsx").then((module) => module.PlacesPanel));

/** The lots that expire soon, loaded when shown. */
const Expiring = lazyScreen(() => import("./Expiring.tsx").then((module) => module.Expiring));

/** The labels of pieces and lots, loaded for those who may print them. */
const Labels = lazyScreen(() => import("./Labels.tsx").then((module) => module.Labels));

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

/** Each view's panel by its own title. */
const TITLES: Readonly<Record<StockTab, string>> = {
  ...STOCK_VIEW_NAMES,
  "to-send": stockToSend.title,
  movements: copy.movements.title,
};

/**
 * The page before the stock comes: the view's panel, and the head's two buttons. What not everybody may have, a button or
 * the name of a view, waits for who is signed in, as access is everything until whoami answers.
 */
function StockWaits({ view, ...read }: ComponentProps<typeof PanelWaits> & { readonly view: StockTab }) {
  const { mayCall } = useAccess();
  const settled = useAccessSettled();
  const shown = mayOpenView(view, mayCall) ? view : STOCK_VIEWS[0];
  const isNamed = settled || mayOpenView(view, () => false);
  const mayRecord = settled && KINDS.some((kind) => mayCall(RECORDING[kind]));
  return (
    <div className={styles.screen}>
      <WaitingAction
        loaded={read.loaded}
        label={copy.upload.title}
        icon={VERBS.upload}
        may={settled && mayCall("POST /api/stock/movements")}
      />
      <WaitingAction loaded={read.loaded} label={copy.record.title} may={mayRecord} />
      <Panel titleId="stock-waits" title={isNamed ? TITLES[shown] : copy.title} titleHidden={!isNamed}>
        <PanelWaits {...read} />
      </Panel>
    </div>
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
    return loaded.state === "loaded" ? null : <StockWaits view={view} loaded={loaded} onRetry={retry} />;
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
