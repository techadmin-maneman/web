// A technician's Kit tab: what their kit holds of each consumable, as the stock ledger counts it, each with the state
// Stock gives it by the same rule (../stock/stock-state.tsx), or what it is short of for the visits already allotted to
// them. A movement is recorded here, in the drawer Stock opens, starting at their kit, and a count of an item asked for
// from its row. A job's use comes out of the kit as the technician records it on their phone.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { Refusal } from "@maneman/ui/Refusal";
import { Failed, PanelLoading, PanelFailed } from "@maneman/ui/States";
import { ACTIONS, FIGURE, RowActions, Table } from "@maneman/ui/Table";
import { SortHeads } from "@maneman/ui/TableTools";
import { Toast } from "@maneman/ui/Toast";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView } from "@maneman/ui/useTableView";
import { states } from "@maneman/ui/words";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { amountOf, skusFor } from "@maneman/web-kit/figures";
import { errorText } from "@maneman/web-kit/refusal";
import { firstNameOf } from "@rules/lib/names.ts";
import { useState } from "react";
import { api, type Stock, type TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { counts } from "../content/counts.ts";
import { stock } from "../content/stock.ts";
import { countsApi } from "../counts/index.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { RecordMovement, StateBadge, stateOf } from "../stock/index.ts";
import { useKitShortfalls, type KitShort } from "./roster-status.tsx";
import styles from "./technician-kit.module.css";

const copy = technicians.kit;

type Holding = Stock["holdings"][number];

/** A code the kit holds none of, as a row: nothing on hand, never counted. */
const noneHeld = (code: string, place: string): Holding => ({
  consumable_code: code,
  place_id: place,
  quantity: 0,
  low: false,
  counted_at: null,
  reserved: 0,
  lots: [],
});

/** What a count asked for from a row came to: sent, or refused in words. */
type Asked = { readonly sent: string } | { readonly refused: string };

/**
 * How much short the kit is of a code for the visits allotted ahead, against what it holds now, so a movement just
 * recorded counts; 0 where it holds enough. Below zero holds nothing, as the demand reads it.
 */
const shortBy = (short: KitShort | undefined, held: number): number =>
  short === undefined ? 0 : Math.max(0, short.expected - Math.max(held, 0));

/** How many whole SKUs cover what a kit is short of. */
const skusShort = (consumable: Stock["consumables"][number] | undefined, by: number): number =>
  consumable === undefined ? by : skusFor(by, consumable);

function KitRow({
  kitStock,
  holding,
  place,
  short,
  ask,
}: {
  kitStock: Stock;
  holding: Holding;
  place: string;
  short: KitShort | undefined;
  /** The way to ask for a count, for those who may; null for everyone else. */
  ask: ((code: string) => Promise<void>) | null;
}) {
  const consumable = kitStock.consumables.find((each) => each.code === holding.consumable_code);
  const name = consumable?.name ?? holding.consumable_code;
  const by = shortBy(short, holding.quantity);
  return (
    <tr>
      <th scope="row">{name}</th>
      <td className={FIGURE}>
        {consumable === undefined ? holding.quantity : stock.held(holding.quantity, consumable)}
      </td>
      <td>
        {by > 0 ? (
          <Badge tone="warning">{copy.shortBy(amountOf(skusShort(consumable, by), consumable?.sku ?? ""))}</Badge>
        ) : (
          consumable !== undefined && <StateBadge state={stateOf(kitStock, consumable, place)} />
        )}
      </td>
      <td>{holding.counted_at === null ? <NoValue /> : shortDate(indiaDate(holding.counted_at))}</td>
      {ask !== null && (
        <td className={ACTIONS}>
          {/* A count needs something on record to count against. */}
          {holding.quantity !== 0 && (
            <RowActions>
              <AskCount name={name} onAsk={() => ask(holding.consumable_code)} />
            </RowActions>
          )}
        </td>
      )}
    </tr>
  );
}

/** A count of one item in the kit, asked for now: a task for the technician, as Counts starts one. */
function AskCount({ name, onAsk }: { name: string; onAsk: () => Promise<void> }) {
  const [busy, once] = useOneAtATime();
  return (
    <Button
      variant="outline"
      size="small"
      icon={ACTION_ICONS.clipboardCheck}
      busy={busy}
      onClick={() => void once(onAsk)}
    >
      {copy.askCount(name)}
    </Button>
  );
}

/** What the kit holds, each column sorting: by item, how much, its state and when last counted. */
function KitTable({
  kitStock,
  held,
  technician,
  shorts,
}: {
  kitStock: Stock;
  held: readonly Holding[];
  technician: TechnicianSummary;
  shorts: readonly KitShort[];
}) {
  const place = technician.id;
  const mayAsk = useAccess().mayCall("POST /api/count-tasks");
  const [asked, setAsked] = useState<Asked | null>(null);
  const ask = async (code: string) => {
    setAsked(null);
    const answer = await countsApi.startCount({ place_id: place, consumable_code: code });
    setAsked(
      answer.ok ? { sent: copy.counting(firstNameOf(technician.name)) } : { refused: errorText(counts.errors, answer) },
    );
  };
  const shortOf = (holding: Holding) => shorts.find((short) => short.consumable_code === holding.consumable_code);
  const consumableOf = (holding: Holding) => kitStock.consumables.find((each) => each.code === holding.consumable_code);
  const nameOf = (holding: Holding) => consumableOf(holding)?.name ?? holding.consumable_code;
  // A shortfall sorts by how much, its figure padded so 3 comes before 14.
  const stateWords = (holding: Holding) => {
    const consumable = consumableOf(holding);
    const by = shortBy(shortOf(holding), holding.quantity);
    if (by > 0) return copy.shortBy(String(skusShort(consumable, by)).padStart(9, "0"));
    return consumable === undefined ? "" : (stateOf(kitStock, consumable, place)?.word ?? "");
  };
  const view = useTableView(held, [
    { label: copy.columns.item, sort: nameOf },
    { label: copy.columns.held, sort: (holding: Holding) => holding.quantity, figure: true },
    { label: copy.columns.status, sort: stateWords },
    { label: copy.columns.counted, sort: (holding: Holding) => holding.counted_at ?? "" },
    ...(mayAsk ? [{ label: copy.columns.actions }] : []),
  ]);
  return (
    <>
      <Table fixed className={mayAsk ? styles.asking : styles.kit}>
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
              ask={mayAsk ? ask : null}
            />
          ))}
        </tbody>
      </Table>
      {asked !== null && "sent" in asked && <Toast>{asked.sent}</Toast>}
      {asked !== null && "refused" in asked && <Refusal className={styles.refusal} said={asked.refused} />}
    </>
  );
}

/**
 * What the kit is short of for the visits allotted ahead, in a notice above it, each item by how much against what it
 * holds now; or that what the visits need could not be read.
 */
function ShortNotice({
  kitStock,
  place,
  shortfalls,
}: {
  kitStock: Stock;
  place: string;
  shortfalls: ReturnType<typeof useKitShortfalls>;
}) {
  if (shortfalls.state === "failed") {
    return (
      <Failed message={copy.shortUnread} retry={states.retry} onRetry={shortfalls.retry} className={styles.unread} />
    );
  }
  const short = (shortfalls.byTechnician.get(place) ?? []).flatMap((each) => {
    const consumable = kitStock.consumables.find((one) => one.code === each.consumable_code);
    const holding = kitStock.holdings.find(
      (one) => one.place_id === place && one.consumable_code === each.consumable_code,
    );
    const by = shortBy(each, holding?.quantity ?? 0);
    return by > 0 ? [{ consumable, code: each.consumable_code, by }] : [];
  });
  // Hair systems by their count together, since their names are a product's whole spec; the rest by name.
  const systems = short.filter((each) => each.consumable?.hair_system === true);
  const items = [
    ...short
      .filter((each) => each.consumable?.hair_system !== true)
      .map((each) =>
        copy.shortItem(
          each.consumable?.name ?? each.code,
          skusShort(each.consumable, each.by),
          each.consumable?.sku ?? "",
        ),
      ),
    ...(systems.length === 0 ? [] : [copy.shortSystems(systems.reduce((sum, each) => sum + each.by, 0))]),
  ];
  return items.length === 0 ? null : <Notice tone="warning">{copy.shortNotice(items)}</Notice>;
}

export function Kit({ technician }: { technician: TechnicianSummary }) {
  const [loaded, retry] = useLoad(api.stock);
  const shortfalls = useKitShortfalls();
  /** The stock as the last movement left it, so the kit follows without reading it again. */
  const [after, setAfter] = useState<Stock | null>(null);

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;

  const kitStock = after ?? loaded.value;
  const shorts = shortfalls.byTechnician.get(technician.id) ?? [];
  const holdings = kitStock.holdings.filter((holding) => holding.place_id === technician.id);
  // What the visits need that the kit holds none of, a hair system most of all, a row at nothing, so each is named.
  const held = [
    ...holdings,
    ...shorts
      .filter((short) => !holdings.some((holding) => holding.consumable_code === short.consumable_code))
      .map((short) => noneHeld(short.consumable_code, technician.id)),
  ];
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
      <ShortNotice kitStock={kitStock} place={technician.id} shortfalls={shortfalls} />
      {held.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <KitTable kitStock={kitStock} held={held} technician={technician} shorts={shorts} />
      )}
      <Note>{copy.scanned}</Note>
    </Panel>
  );
}
