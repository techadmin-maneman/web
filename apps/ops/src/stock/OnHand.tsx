// Stock · On hand (docs/decisions/0159-stock-views-and-expiry.md): what is held, a row an item that opens to the places
// keeping it, or a row a place that opens to its items. The search and the lists narrow what is kept, and what is left
// is summed. A place low or out has a button that sends or orders what it asks for
// (docs/decisions/0451-what-to-send-or-order.md, point 11).

import { Badge } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ExpandedRow, ExpandListRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { ListRow, ListRows, type EndTone } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { Segmented } from "@maneman/ui/Segmented";
import { ACTIONS, CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { Toolbar } from "@maneman/ui/Toolbar";
import { WholeWords } from "@maneman/ui/WholeWords";
import { classes } from "@maneman/ui/classes";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { addDays, indiaDate, listDate } from "@maneman/web-kit/dates";
import { sumOf } from "@maneman/web-kit/figures";
import { amountsWhole, dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";
import type { ReactNode, RefObject } from "react";
import type { Stock } from "../api.ts";
import { shell } from "../content/shell.ts";
import { stockPlaces } from "../content/stock-places.ts";
import { stock as copy } from "../content/stock.ts";
import { stockToSend } from "../content/stock-to-send.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useIsPhone } from "../lib/media.ts";
import {
  groupsOf,
  needsOf,
  placeOrder,
  pressing,
  statesOf,
  valueOf,
  type Group,
  type Kept,
  type StockView,
} from "./kept-stock.ts";
import { placeName } from "./StockForm.tsx";
import { StateBadge, type State } from "./stock-state.tsx";
import { ActsCell, type Act } from "./to-send-parts.tsx";
import type { Costs } from "./useCosts.ts";
import styles from "./on-hand.module.css";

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

const standing = ({ kept }: Group): string =>
  copy.standing(statesOf(kept).map(({ state, count }) => ({ word: state.word, count })));

const soonest = ({ kept }: Group): string | null =>
  kept.flatMap(({ expires }) => expires ?? []).reduce<string | null>((a, b) => (a === null || b < a ? b : a), null);

const lastCounted = ({ kept }: Group): string | null =>
  kept.flatMap(({ countedAt }) => countedAt ?? []).reduce<string | null>((a, b) => (a === null || b > a ? b : a), null);

/** What each view says of its rows. */
interface View {
  readonly by: StockView;
  readonly stock: Stock;
  readonly costs: Costs;
  /** What a place's button does about an item; null for those who may neither send nor order, who have no column. */
  readonly actsOf: ((kept: Kept) => readonly Act[]) | null;
}

const heldIn = ({ by }: View, { item, kept }: Group): string =>
  by === "item"
    ? copy.held(
        sumOf(kept, (each) => each.quantity),
        item,
      )
    : copy.items(kept.filter(({ quantity }) => quantity > 0).length);

/** What is on its way to the row's places, or how many items are on their way to the place; null for nothing. */
function comingIn({ by }: View, { item, kept }: Group): string | null {
  const coming = kept.filter(({ onItsWay }) => onItsWay > 0);
  if (coming.length === 0) return null;
  if (by === "place") return copy.items(coming.length);
  return copy.coming(
    copy.held(
      sumOf(coming, (each) => each.onItsWay),
      item,
    ),
  );
}

const comingAt = ({ item, onItsWay }: Kept): string | null =>
  onItsWay > 0 ? copy.coming(copy.held(onItsWay, item)) : null;

/** A row beneath: the place of an item, or the item at a place. */
const nameOf = ({ by, stock }: View, { item, place }: Kept): string =>
  keptWhole(by === "item" ? placeName(stock, place.id) : dotsKept(item.name));

const groupName = ({ by, stock }: View, { item, place }: Group): string =>
  keptWhole(by === "item" ? dotsKept(item.name) : placeName(stock, place.id));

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
    },
  ];
}

/** At cost, in a line of a row's detail; null where there is none to say. */
const valueLine = ({ costs }: View, kept: readonly Kept[]): string | null =>
  costs !== null && typeof costs === "object" ? roundRupees(valueOf(kept, costs.at)) : null;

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
      {on < stock.today && <Badge tone="error">{copy.expired}</Badge>}
      {on >= stock.today && soon && <Badge tone="warning">{copy.expiresSoon}</Badge>}
    </span>
  );
}

function Status({ kept: { item, state, enough, level } }: { readonly kept: Kept }) {
  return (
    <>
      <StateBadge state={state} />
      {enough && <Badge tone="done">{copy.enough}</Badge>}
      {level !== null && <CellDetail>{copy.reorderAt(copy.held(level, item))}</CellDetail>}
    </>
  );
}

/** The day the soonest lot expires, or expired, in a line of a row's detail. */
function expiryLine(stock: Stock, on: string | null): string | null {
  if (on === null) return null;
  return copy.phone[on < stock.today ? "expired" : "expires"](listDate(on, Number(stock.today.slice(0, 4))));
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

interface Drawn {
  readonly view: View;
  readonly table: TableView<Group>;
  readonly opened: ReturnType<typeof useOpened>;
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

const endToneOf = (state: State | null): EndTone => {
  if (state === null) return "plain";
  return state.tone === "error" ? "error" : "warning";
};

const BELOW = { rule: "warning" } as const;

/** On a phone the row itself opens the drawer. */
function pressOf(acts: readonly Act[]) {
  const [act] = acts;
  return act !== undefined && "press" in act ? { chevron: true, onClick: act.press } : {};
}

/** A place's phone row of an item, or an item's of a place: how it stands at the end, else what is held. */
function KeptListRow({ view, kept }: { readonly view: View; readonly kept: Kept }) {
  const { item, state, level, expires } = kept;
  const { stock } = view;
  const held = copy.held(kept.quantity, item);
  const coming = comingAt(kept);
  return (
    <ListRow
      title={nameOf(view, kept)}
      meta={amountsWhole(
        dotted(
          state === null ? null : held,
          kept.reserved > 0 ? copy.reserved(kept.reserved) : null,
          level === null ? null : copy.reorderAt(copy.held(level, item)),
          expiryLine(stock, expires),
          coming === null ? null : copy.phone.onItsWay(coming),
        ),
      )}
      end={state?.word ?? amountsWhole(held)}
      endTone={endToneOf(state)}
      {...(state?.need === "below" ? BELOW : {})}
      {...pressOf(view.actsOf?.(kept) ?? [])}
    />
  );
}

function PhoneList({ view, table, opened }: Drawn) {
  return (
    <>
      <ListRows label={copy.onHand} inPanel>
        {table.shown.map((group) => {
          const coming = comingIn(view, group);
          return (
            <ExpandListRow
              key={group.key}
              {...opened(group.key)}
              title={groupName(view, group)}
              meta={amountsWhole(
                dotted(
                  heldIn(view, group),
                  coming === null ? null : copy.phone.onItsWay(coming),
                  standing(group) || null,
                  view.by === "item" && group.item.retired ? copy.retired : null,
                  valueLine(view, group.kept),
                ),
              )}
              label={groupName(view, group)}
              {...(needsOf(group.kept)[0] === 0 ? {} : BELOW)}
            >
              {group.kept.map((kept) => (
                <KeptListRow key={`${kept.item.code} ${kept.place.id}`} view={view} kept={kept} />
              ))}
            </ExpandListRow>
          );
        })}
      </ListRows>
      <ListTotal view={table} />
    </>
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
