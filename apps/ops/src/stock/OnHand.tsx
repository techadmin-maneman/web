// Stock · On hand (docs/decisions/0159-stock-views-and-expiry.md): what is held, a row an item that opens to the places
// keeping it, or a row a place that opens to its items. The search and the lists narrow what is kept, and what is left
// is summed. A place low or out has a button that sends or orders what it asks for
// (docs/decisions/0451-what-to-send-or-order.md, point 11).

import { Badge } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ExpandedRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { Segmented } from "@maneman/ui/Segmented";
import { ACTIONS, CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { Toolbar } from "@maneman/ui/Toolbar";
import { WholeWords } from "@maneman/ui/WholeWords";
import { classes } from "@maneman/ui/classes";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { addDays, indiaDate, listDate } from "@maneman/web-kit/dates";
import { sumOf } from "@maneman/web-kit/figures";
import { roundRupees } from "@maneman/web-kit/money";
import type { ReactNode, RefObject } from "react";
import type { Stock } from "../api.ts";
import { shell } from "../content/shell.ts";
import { stockPlaces } from "../content/stock-places.ts";
import { stock as copy } from "../content/stock.ts";
import { stockToSend } from "../content/stock-to-send.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useIsPhone } from "../lib/media.ts";
import { groupsOf, placeOrder, pressing, valueOf, type Group, type Kept, type StockView } from "./kept-stock.ts";
import { placeName } from "./StockForm.tsx";
import { StateBadge } from "./stock-state.tsx";
import { ActsCell } from "./to-send-parts.tsx";
import { PhoneList } from "./OnHandList.tsx";
import {
  comingAt,
  comingIn,
  expiryLine,
  groupName,
  heldIn,
  lastCounted,
  nameOf,
  soonest,
  standing,
  valueLine,
  type Drawn,
  type View,
} from "./on-hand-words.ts";
import type { Costs } from "./useCosts.ts";
import styles from "./on-hand.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

/** The switch over the panel, each view with how many rows it has. */
export function OnHandSwitch(props: {
  readonly kept: readonly Kept[];
  readonly view: StockView;
  readonly onView: (view: StockView) => void;
}) {
  const { kept, view, onView } = props;
  const words = copy.show;
  return (
    <Toolbar label={words.label}>
      <Segmented
        label={words.label}
        options={[
          ["item", words.item, groupsOf(kept, "item").length],
          ["place", words.place, groupsOf(kept, "place").length],
        ]}
        value={view}
        onChange={onView}
      />
    </Toolbar>
  );
}

/**
 * As the table narrows, when it was last counted goes beneath a row's name, then what is on its way beneath what is
 * held, then when that soonest expires and its value.
 */
const COUNTED = "early";
const COMING = "second";
const EXPIRES = "third";

const countedOn = (stock: Stock, at: string): string => listDate(indiaDate(at), Number(stock.today.slice(0, 4)));

const statusWord = ({ state, enough }: Kept): string => state?.word ?? (enough ? copy.enough : "");

const narrowsOf = ({ stock }: View): readonly Column<Kept>[] => [
  { label: copy.consumable, choice: ({ item }) => item.name },
  { label: copy.place, choice: ({ place }) => placeName(stock, place.id) },
  { label: copy.columns.status, choice: statusWord },
];

/** The columns, `Last counted` a place's alone to sort by: an item is counted a place at a time. */
function columnsOf(view: View): readonly Column<Group>[] {
  const { by, costs } = view;
  const byItem = by === "item";
  const at = costs !== null && typeof costs === "object" ? costs.at : null;
  const columns: Column<Group>[] = [
    byItem
      ? { label: copy.consumable, sort: ({ item }) => item.name, className: styles.name }
      : { label: copy.place, sort: ({ place }) => placeOrder(place), className: styles.name },
    {
      label: copy.columns.held,
      sort: ({ item, kept }) =>
        byItem ? sumOf(kept, (each) => each.quantity) / item.sku_size : kept.filter((each) => each.quantity > 0).length,
      figure: true,
      className: styles.held,
    },
    {
      label: copy.columns.onItsWay,
      sort: ({ item, kept }) =>
        byItem ? sumOf(kept, (each) => each.onItsWay) / item.sku_size : kept.filter((each) => each.onItsWay > 0).length,
      figure: true,
      className: styles.coming,
      givesWay: COMING,
    },
    { label: copy.columns.status, sort: pressing, className: styles.status },
    {
      label: copy.columns.expires,
      sort: (group) => soonest(group) ?? "9999",
      className: styles.expires,
      givesWay: EXPIRES,
    },
    {
      label: copy.columns.counted,
      ...(byItem ? {} : { sort: (group: Group) => lastCounted(group) ?? "" }),
      className: styles.counted,
      givesWay: COUNTED,
    },
  ];
  if (costs === null) return columns;
  const total = (groups: readonly Group[]) =>
    at === null
      ? ""
      : roundRupees(
          valueOf(
            groups.flatMap((group) => group.kept),
            at,
          ),
        );
  return [
    ...columns,
    {
      label: copy.columns.value,
      ...(at === null ? {} : { sort: ({ kept }: Group) => valueOf(kept, at) }),
      ...(costs === "failed" ? {} : { total }),
      figure: true,
      className: styles.value,
      givesWay: EXPIRES,
      under: copy.columns.held,
    },
  ];
}

/** At cost: nothing while the costs load, so the column keeps its place. */
function Value({ kept, costs }: { readonly kept: readonly Kept[]; readonly costs: Costs }) {
  if (costs === null) return null;
  return (
    <td className={classes(FIGURE, givesWay(EXPIRES))}>
      {costs === "failed" && <NoValue />}
      {typeof costs === "object" && roundRupees(valueOf(kept, costs.at))}
    </td>
  );
}

/** The day the soonest lot expires, and whether that is past or within the warning's days. */
function Expires({ stock, on }: { readonly stock: Stock; readonly on: string | null }) {
  if (on === null) return <NoValue />;
  const soon = on <= addDays(stock.today, stock.expiry_warning_days);
  return (
    <span className={styles.dated}>
      {listDate(on, Number(stock.today.slice(0, 4)))}
      {on < stock.today && <Badge tone={STATE_TONES.lot.expired}>{copy.expired}</Badge>}
      {on >= stock.today && soon && <Badge tone={STATE_TONES.lot.soon}>{copy.expiresSoon}</Badge>}
    </span>
  );
}

function Status({ kept: { item, state, enough, level } }: { readonly kept: Kept }) {
  return (
    <>
      <StateBadge state={state} />
      {enough && <Badge tone={STATE_TONES.stock.enough}>{copy.enough}</Badge>}
      {level !== null && <CellDetail>{copy.reorderAt(copy.held(level, item))}</CellDetail>}
    </>
  );
}

interface BeneathHeldProps {
  readonly stock: Stock;
  readonly coming: string | null;
  readonly expires: string | null;
  readonly value: string | null;
}

/** What is on its way, when what is held soonest expires and its value, once their own columns have given way. */
function BeneathHeld({ stock, coming, expires, value }: BeneathHeldProps) {
  const expiry = expiryLine(stock, expires);
  return (
    <>
      {coming !== null && <CellDetail once={COMING}>{copy.phone.onItsWay(coming)}</CellDetail>}
      {expiry !== null && <CellDetail once={EXPIRES}>{expiry}</CellDetail>}
      {value !== null && <CellDetail once={EXPIRES}>{value}</CellDetail>}
    </>
  );
}

function KeptRow({ view, kept }: { readonly view: View; readonly kept: Kept }) {
  const { stock, costs } = view;
  const counted = kept.countedAt === null ? null : countedOn(stock, kept.countedAt);
  const coming = comingAt(kept);
  return (
    <ExpandedRow
      head={
        <>
          <WholeWords text={nameOf(view, kept)} />
          <CellDetail once={COUNTED}>
            {counted === null ? copy.phone.notCounted : copy.phone.counted(counted)}
          </CellDetail>
        </>
      }
      cells={
        <>
          <td className={FIGURE}>
            {copy.held(kept.quantity, kept.item)}
            {kept.reserved > 0 && <CellDetail>{copy.reserved(kept.reserved)}</CellDetail>}
            <BeneathHeld stock={stock} coming={coming} expires={kept.expires} value={valueLine(view, [kept])} />
          </td>
          <td className={classes(FIGURE, givesWay(COMING))}>{coming ?? <NoValue />}</td>
          <td>
            <Status kept={kept} />
          </td>
          <td className={givesWay(EXPIRES)}>
            <Expires stock={stock} on={kept.expires} />
          </td>
          <td className={givesWay(COUNTED)}>{counted ?? copy.neverCounted}</td>
          <Value kept={[kept]} costs={costs} />
          {view.actsOf !== null && <ActsCell acts={view.actsOf(kept)} />}
        </>
      }
    />
  );
}

/** What a row is, beneath its name: a retired item, or a place's kind. */
function metaOf({ by }: View, { item, place }: Group): string | undefined {
  if (by === "place") return stockPlaces.kinds[place.kind];
  return item.retired ? copy.retired : undefined;
}

function DeskTable({ view, table, opened }: Drawn) {
  const { by, stock, costs, actsOf } = view;
  return (
    <TableScroll labelledBy="stock-on-hand">
      <Table fixed>
        <thead>
          <tr>
            <SortHeads view={table} />
            {actsOf !== null && (
              <th scope="col" className={classes(ACTIONS, styles.acts)}>
                {stockToSend.columns.action}
              </th>
            )}
          </tr>
        </thead>
        {table.shown.map((group) => {
          const counted = by === "item" ? null : lastCounted(group);
          const coming = comingIn(view, group);
          return (
            <ExpandRows
              key={group.key}
              {...opened(group.key)}
              name={<WholeWords text={groupName(view, group)} />}
              meta={metaOf(view, group)}
              cells={
                <>
                  <td className={FIGURE}>
                    {heldIn(view, group)}
                    <BeneathHeld
                      stock={stock}
                      coming={coming}
                      expires={soonest(group)}
                      value={valueLine(view, group.kept)}
                    />
                  </td>
                  <td className={classes(FIGURE, givesWay(COMING))}>{coming ?? <NoValue />}</td>
                  <td>{standing(group)}</td>
                  <td className={givesWay(EXPIRES)}>
                    <Expires stock={stock} on={soonest(group)} />
                  </td>
                  <td className={givesWay(COUNTED)}>
                    {by === "place" && (counted === null ? copy.neverCounted : countedOn(stock, counted))}
                  </td>
                  <Value kept={group.kept} costs={costs} />
                  {actsOf !== null && <td className={ACTIONS} />}
                </>
              }
            >
              {group.kept.map((kept) => (
                <KeptRow key={`${kept.item.code} ${kept.place.id}`} view={view} kept={kept} />
              ))}
            </ExpandRows>
          );
        })}
        <TableTotal view={table} after={actsOf === null ? 0 : 1} />
      </Table>
    </TableScroll>
  );
}

/** Items, where each item and its low level is set. The sentence before it ends with it. */
const noItems = (
  <>
    {copy.none} <OpsLink to="/items">{shell.sections.items}</OpsLink>.
  </>
);

function OnHandTable({ kept, view }: { readonly kept: readonly Kept[]; readonly view: View }) {
  const narrowed = useTableView(kept, narrowsOf(view), {
    search: ({ item, place }) => `${item.name} ${placeName(view.stock, place.id)}`,
  });
  const table = useTableView(groupsOf(narrowed.matched, view.by), columnsOf(view));
  const drawn = { view, table, opened: useOpened() };
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={narrowed} sorting={table} label={copy.narrow} />
      {phone ? <PhoneList {...drawn} /> : <DeskTable {...drawn} />}
      {/* What is kept says whether a search left none; the rows, whether there are more of them to show. */}
      {narrowed.matching === 0 ? <TableEnd view={narrowed} /> : <TableEnd view={table} />}
    </>
  );
}

export function OnHand(
  props: View & {
    readonly kept: readonly Kept[];
    readonly headingRef: RefObject<HTMLHeadingElement | null>;
    /** Above the table: what did not load of it. */
    readonly notice: ReactNode;
  },
) {
  const { kept, headingRef, notice, ...view } = props;
  return (
    <Panel titleId="stock-on-hand" title={copy.onHand} headingRef={headingRef}>
      {notice}
      {view.stock.consumables.length === 0 ? (
        <EmptyState look="panel" line={noItems} />
      ) : (
        <OnHandTable kept={kept} view={view} />
      )}
    </Panel>
  );
}
