// A technician's Kit tab: what they asked for and did not receive, and their tools (./KitPanels.tsx); and what their kit
// holds of each consumable, as the stock ledger counts it, each with the state Stock gives it by the same rule
// (../stock/stock-state.tsx), or what it is short of for the visits already allotted to them. Their kit is issued here,
// or items sent, a movement recorded in the drawer Stock opens, starting at their kit, and a count asked for by item.

import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { RefusedPress } from "@maneman/ui/Refusal";
import { Failed, PanelLoading, PanelFailed } from "@maneman/ui/States";
import { ACTIONS, FIGURE, RowActions, Table } from "@maneman/ui/Table";
import { SortHeads } from "@maneman/ui/TableTools";
import { Toast } from "@maneman/ui/Toast";
import { WholeWords } from "@maneman/ui/WholeWords";
import form from "@maneman/ui/forms.module.css";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView } from "@maneman/ui/useTableView";
import { states } from "@maneman/ui/words";
import { indiaDate } from "@maneman/web-kit/dates";
import { amountOf, skusFor } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { firstNameOf } from "@rules/lib/names.ts";
import { useCallback, useRef, useState, type RefObject } from "react";
import { api, type Stock, type TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { counts } from "../content/counts.ts";
import { kits } from "../content/kits.ts";
import { stock } from "../content/stock.ts";
import { countsApi } from "../counts/index.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { kitsApi } from "../kit-templates/index.ts";
import { useAccess } from "../lib/access.ts";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { useSaid } from "../lib/said.ts";
import { RecordMovement, StateBadge, stateOf, withoutTools } from "../stock/index.ts";
import { Requested, SendAction, TheirTools } from "./KitPanels.tsx";
import { NotReceived } from "./NotReceived.tsx";
import { useKitShortfalls, type KitShort } from "./roster-status.tsx";
import styles from "./technician-kit.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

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
  free: 0,
  lots: [],
});

/** What a count asked for from a row came to: sent, or refused in words. */
type Asked = { readonly sent: string } | { readonly refused: string; readonly code: string };

/**
 * How much short the kit is of a code for the visits allotted ahead, against what it holds now and has on its way, so
 * a movement just recorded counts; 0 where that is enough. Below zero holds nothing, as the demand reads it.
 */
function shortBy(kitStock: Stock, place: string, short: KitShort | undefined): number {
  if (short === undefined) return 0;
  const code = short.consumable_code;
  const held = kitStock.holdings.find((each) => each.place_id === place && each.consumable_code === code)?.quantity;
  const coming = kitStock.in_transit
    .filter((each) => each.to === place && each.consumable_code === code)
    .reduce((sum, each) => sum + each.quantity, 0);
  return Math.max(0, short.expected - Math.max(held ?? 0, 0) - coming);
}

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
  const by = shortBy(kitStock, place, short);
  return (
    <tr>
      <th scope="row">
        <WholeWords text={keptWhole(name)} />
      </th>
      <td className={FIGURE}>
        {consumable === undefined ? holding.quantity : stock.held(holding.quantity, consumable)}
      </td>
      <td>
        {by > 0 ? (
          <Badge tone={STATE_TONES.technician.kit_short}>
            {copy.shortBy(amountOf(skusShort(consumable, by), consumable?.sku ?? ""))}
          </Badge>
        ) : (
          consumable !== undefined && <StateBadge state={stateOf(kitStock, consumable, place)} />
        )}
      </td>
      <td>{holding.counted_at === null ? <NoValue /> : plainDay(indiaDate(holding.counted_at))}</td>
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
    <Button variant="secondary" size="small" icon={VERBS.count} busy={busy} onClick={() => void once(onAsk)}>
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
      answer.ok
        ? { sent: copy.counting(firstNameOf(technician.name)) }
        : { refused: errorText(counts.errors, answer), code },
    );
  };
  const shortOf = (holding: Holding) => shorts.find((short) => short.consumable_code === holding.consumable_code);
  const consumableOf = (holding: Holding) => kitStock.consumables.find((each) => each.code === holding.consumable_code);
  const nameOf = (holding: Holding) => consumableOf(holding)?.name ?? holding.consumable_code;
  // A shortfall sorts by how much, its figure padded so 3 comes before 14.
  const stateWords = (holding: Holding) => {
    const consumable = consumableOf(holding);
    const by = shortBy(kitStock, place, shortOf(holding));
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
      <Table className={mayAsk ? styles.asking : styles.kit}>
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
      {asked !== null && "refused" in asked && (
        <RefusedPress
          row={kitStock.consumables.find((each) => each.code === asked.code)?.name ?? asked.code}
          said={asked.refused}
          again={() => void ask(asked.code)}
        />
      )}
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
    const by = shortBy(kitStock, place, each);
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

/** What the kit holds of each consumable, with what the visits need that it holds none of. */
function KitStock({
  kitStock,
  technician,
  heading,
}: {
  kitStock: Stock;
  technician: TechnicianSummary;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const shortfalls = useKitShortfalls();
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
    <Panel titleId="technician-kit" title={kits.tab.stock} headingRef={heading}>
      <ShortNotice kitStock={kitStock} place={technician.id} shortfalls={shortfalls} />
      {held.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <KitTable kitStock={kitStock} held={held} technician={technician} shorts={shorts} />
      )}
    </Panel>
  );
}

export function Kit({ technician }: { technician: TechnicianSummary }) {
  const { id } = technician;
  const [readStock, retryStock, setStock] = useLoad(api.stock);
  const [readKit, retryKit, setKit] = useLoad(useCallback(() => kitsApi.technician(id), [id]));
  const stockNow = valueOfLoad(readStock);
  const kit = valueOfLoad(readKit);
  const [said, say] = useSaid();
  const stockHeading = useRef<HTMLHeadingElement>(null);
  const toStock = useHeadingAfter(stockHeading);
  const maySend = useAccess().mayCall("POST /api/technicians/{id}/kit/deliveries");

  if (stockNow === null || kit === null) {
    return (
      <Panel titleId="technician-kit" title={kits.tab.stock}>
        {readStock.state === "failed" && <PanelFailed onRetry={retryStock} requestId={readStock.requestId} />}
        {readStock.state !== "failed" && readKit.state === "failed" && (
          <PanelFailed onRetry={retryKit} requestId={readKit.requestId} />
        )}
        {readStock.state !== "failed" && readKit.state !== "failed" && <PanelLoading />}
      </Panel>
    );
  }

  const onKit = (next: typeof kit, words: string) => {
    setKit(next);
    say(words);
  };
  const kitStock = withoutTools(stockNow);
  // What they did not receive is listed as that until it is settled.
  const tools = kit.tools.filter((tool) => tool.status !== "not_received");
  return (
    <div className={form.screen}>
      <PageActions>
        {maySend && <SendAction technician={technician} kit={kit} onKit={onKit} onIssued={say} />}
        <RecordMovement stock={kitStock} at={id} onRecorded={setStock} />
      </PageActions>
      {kit.request !== null && (
        <Requested technician={technician} request={kit.request} onKit={onKit} onEmptied={toStock} />
      )}
      {kit.not_received.length > 0 && (
        <NotReceived technician={technician} items={kit.not_received} onKit={onKit} onEmptied={toStock} />
      )}
      <KitStock kitStock={kitStock} technician={technician} heading={stockHeading} />
      {tools.length > 0 && <TheirTools title={kits.tab.tools} tools={tools} />}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </div>
  );
}
