// A technician's Kit tab: what their kit holds of each consumable, as the stock ledger counts it, each with the state
// Stock gives it by the same rule (../stock/stock-state.tsx). A movement is recorded here, in the drawer Stock opens,
// starting at their kit. A job's use comes out of the kit as the technician records it on their phone.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { Note } from "@maneman/ui/Note";
import { Notice } from "@maneman/ui/Notice";
import { Toast } from "@maneman/ui/Toast";
import { errorText } from "@maneman/web-kit/refusal";
import { counts } from "../content/counts.ts";
import { useAccess } from "../lib/access.ts";
import { countsApi } from "../counts/index.ts";
import { useKitShortfalls, type KitShort } from "./roster-status.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RecordMovement, StateBadge, stateOf } from "../stock/index.ts";
import { ACTIONS, FIGURE, Table } from "@maneman/ui/Table";
import { SortHeads } from "@maneman/ui/TableTools";
import { useTableView } from "@maneman/ui/useTableView";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { api, type Stock, type TechnicianSummary } from "../api.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useState } from "react";
import { technicians } from "../content.ts";
import { stock } from "../content/stock.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import styles from "./technician-kit.module.css";

const copy = technicians.kit;

type Holding = Stock["holdings"][number];

/** How much short a kit is of a code for the visits allotted ahead; 0 where it holds enough. */
const shortBy = (short: KitShort | undefined): number => (short === undefined ? 0 : short.expected - short.held);

function KitRow({
  kitStock,
  holding,
  place,
  short,
}: {
  kitStock: Stock;
  holding: Holding;
  place: string;
  short: KitShort | undefined;
}) {
  const consumable = kitStock.consumables.find((each) => each.code === holding.consumable_code);
  const unit = consumable?.unit ?? "";
  return (
    <tr>
      <th scope="row">{consumable?.name ?? holding.consumable_code}</th>
      <td className={FIGURE}>{stock.held(holding.quantity, unit)}</td>
      <td>
        {shortBy(short) > 0 ? (
          <Badge tone="warning">{copy.shortBy(stock.held(shortBy(short), unit))}</Badge>
        ) : (
          consumable !== undefined && <StateBadge state={stateOf(kitStock, consumable, place)} />
        )}
      </td>
      <td>{holding.counted_at === null ? <NoValue /> : shortDate(indiaDate(holding.counted_at))}</td>
      <td className={ACTIONS}>
        <AskCount place={place} code={holding.consumable_code} name={consumable?.name ?? holding.consumable_code} />
      </td>
    </tr>
  );
}

/** A count of one item in the kit, asked for now: a task for the technician, as Counts starts one. */
function AskCount({ place, code, name }: { place: string; code: string; name: string }) {
  const mayAsk = useAccess().mayCall("POST /api/count-tasks");
  const [said, setSaid] = useState<string | null>(null);
  if (!mayAsk) return null;
  return (
    <>
      <Button
        variant="outline"
        size="small"
        icon={ACTION_ICONS.clipboardCheck}
        onClick={() =>
          void countsApi.startCount({ place_id: place, consumable_code: code }).then((answer) => {
            setSaid(answer.ok ? copy.counting(name) : errorText(counts.errors, answer));
          })
        }
      >
        {copy.askCount(name)}
      </Button>
      {said !== null && <Toast>{said}</Toast>}
    </>
  );
}

/** What the kit holds, each column sorting: by item, how much, its state and when last counted. */
function KitTable({
  kitStock,
  held,
  place,
  shorts,
}: {
  kitStock: Stock;
  held: readonly Holding[];
  place: string;
  shorts: readonly KitShort[];
}) {
  const shortOf = (holding: Holding) => shorts.find((short) => short.consumable_code === holding.consumable_code);
  const consumableOf = (holding: Holding) => kitStock.consumables.find((each) => each.code === holding.consumable_code);
  const nameOf = (holding: Holding) => consumableOf(holding)?.name ?? holding.consumable_code;
  const stateWords = (holding: Holding) => {
    const consumable = consumableOf(holding);
    if (shortBy(shortOf(holding)) > 0) return copy.shortBy(String(shortBy(shortOf(holding))));
    return consumable === undefined ? "" : (stateOf(kitStock, consumable, place)?.word ?? "");
  };
  const view = useTableView(held, [
    { label: copy.columns.item, sort: nameOf },
    { label: copy.columns.held, sort: (holding: Holding) => holding.quantity, figure: true },
    { label: copy.columns.status, sort: stateWords },
    { label: copy.columns.counted, sort: (holding: Holding) => holding.counted_at ?? "" },
    { label: copy.columns.actions },
  ]);
  return (
    <Table fixed className={styles.kit}>
      <thead>
        <tr>
          <SortHeads view={view} />
        </tr>
      </thead>
      <tbody>
        {view.shown.map((holding) => (
          <KitRow
            key={holding.consumable_code}
            kitStock={kitStock}
            holding={holding}
            place={place}
            short={shortOf(holding)}
          />
        ))}
      </tbody>
    </Table>
  );
}

/** What the kit is short of for the visits allotted ahead, in a notice above it, each item by how much. */
function ShortNotice({ kitStock, shorts }: { kitStock: Stock; shorts: readonly KitShort[] }) {
  const items = shorts.flatMap((short) => {
    const consumable = kitStock.consumables.find((each) => each.code === short.consumable_code);
    const by = shortBy(short);
    return by > 0
      ? [copy.shortItem(consumable?.name ?? short.consumable_code, stock.held(by, consumable?.unit ?? ""))]
      : [];
  });
  return items.length === 0 ? null : <Notice tone="warning">{copy.shortNotice(items)}</Notice>;
}

export function Kit({ technician }: { technician: TechnicianSummary }) {
  const [loaded, retry] = useLoad(api.stock);
  const shorts = useKitShortfalls().get(technician.id) ?? [];
  /** The stock as the last movement left it, so the kit follows without reading it again. */
  const [after, setAfter] = useState<Stock | null>(null);

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;

  const kitStock = after ?? loaded.value;
  const held = kitStock.holdings.filter((holding) => holding.place_id === technician.id);
  return (
    <Panel titleId="technician-kit" title={copy.title}>
      <PageActions>
        <RecordMovement
          stock={kitStock}
          at={technician.id}
          onRecorded={(next) => {
            setAfter(next);
          }}
        />
      </PageActions>
      <ShortNotice kitStock={kitStock} shorts={shorts} />
      {held.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <KitTable kitStock={kitStock} held={held} place={technician.id} shorts={shorts} />
      )}
      <Note>{copy.scanned}</Note>
    </Panel>
  );
}
