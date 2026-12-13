// Stock · On hand (docs/decisions/0159-stock-views-and-expiry.md): what a place holds of each item. One place at a
// time, as it is picked: its figure, marked when it is low or out, the soonest of its lots to expire and when it was
// last counted, each in a column of its own. With a handful of places, every place side by side as well.

import type { ReactNode } from "react";
import { dotsKept, keptWhole } from "@maneman/web-kit/kept-whole";
import { Badge } from "@maneman/ui/Badge";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ChoiceOptions, Field, Select } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { RowHead } from "@maneman/ui/RowHead";
import { WholeWords } from "@maneman/ui/WholeWords";
import { classes } from "@maneman/ui/classes";
import { CellDetail, columnWidth, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { SortHeads, SortOnce } from "@maneman/ui/TableTools";
import { ViewRows, type EndTone } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { useTableView } from "@maneman/ui/useTableView";
import { addDays, indiaDate, listDate } from "@maneman/web-kit/dates";
import { type Stock } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { shell } from "../content/shell.ts";
import { stock as copy } from "../content/stock.ts";
import form from "@maneman/ui/forms.module.css";
import { placeChoices, placeName } from "./StockForm.tsx";
import { holdingOf } from "./holdings.ts";
import { isEnough, PlaceState, reorderAt, StateBadge, stateOf, type Consumable } from "./stock-state.tsx";
import styles from "./stock.module.css";
import { NoValue } from "@maneman/ui/NoValue";

/** Past this many places, every place side by side grows too wide to read: one place at a time, then. */
const SIDE_BY_SIDE = 6;

/** What the table shows: one place, every place side by side (`place` null), or totals by zone or city. */
export type Showing = { readonly by: "place"; readonly place: string | null } | { readonly by: "zone" | "city" };

const fewPlaces = (stock: Stock) => stock.places.length <= SIDE_BY_SIDE;

/**
 * The warehouse, where the stock comes in, as the redesign opens it; every place side by side is one
 * choice of Whose stock.
 */
export function firstShowing(stock: Stock): Showing {
  const warehouse = stock.places.find((place) => place.kind === "warehouse") ?? stock.places[0];
  return { by: "place", place: warehouse?.id ?? null };
}

/** The one control over the table: which place it shows, or how it adds its places up. */
export function Grouping(props: { stock: Stock; showing: Showing; onShow: (showing: Showing) => void }) {
  const { stock, showing } = props;
  const value = showing.by === "place" ? `place:${showing.place ?? ""}` : showing.by;
  return (
    <Field label={copy.totalsBy} className={styles.whose} look={{ label: styles.whoseLabel }}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={value}
          onChange={(event) => {
            const picked = event.target.value;
            if (picked === "zone" || picked === "city") props.onShow({ by: picked });
            else props.onShow({ by: "place", place: picked.slice("place:".length) || null });
          }}
        >
          {fewPlaces(stock) && <option value="place:">{copy.allPlaces}</option>}
          <ChoiceOptions
            choices={placeChoices(stock).map(([id, name, group]) => [`place:${id}`, name, group] as const)}
          />
          <option value="zone">{copy.byZone}</option>
          <option value="city">{copy.byCity}</option>
        </Select>
      )}
    </Field>
  );
}

type Holding = Stock["holdings"][number];

/** What a place holds of an item, its state beneath: every place side by side has no room for a column of states. */
function Held({ stock, consumable, place }: { stock: Stock; consumable: Consumable; place: string }) {
  const holding = holdingOf(stock, consumable.code, place);
  const state = stateOf(stock, consumable, place);
  return (
    <td className={classes(FIGURE, styles.held)}>
      {copy.held(holding?.quantity ?? 0, consumable)}
      {(holding?.reserved ?? 0) > 0 && <span className={styles.reserved}>{copy.reserved(holding?.reserved ?? 0)}</span>}
      {state !== null && (
        <span className={styles.state}>
          <StateBadge state={state} />
        </span>
      )}
    </td>
  );
}

function Expires({ stock, holding }: { stock: Stock; holding: Holding | undefined }) {
  // The lots come soonest to expire first.
  const soonest = holding?.lots.find((lot) => lot.expires_on !== null)?.expires_on ?? null;
  if (soonest === null)
    return (
      <td>
        <NoValue />
      </td>
    );
  const year = Number(stock.today.slice(0, 4));
  const soon = soonest <= addDays(stock.today, stock.expiry_warning_days);
  return (
    <td>
      <span className={styles.dated}>
        {listDate(soonest, year)}
        {soonest < stock.today && <Badge tone="error">{copy.expired}</Badge>}
        {soonest >= stock.today && soon && <Badge tone="warning">{copy.expiresSoon}</Badge>}
      </span>
    </td>
  );
}

/** Items, where each consumable and its low level is set. The sentence before it ends with it. */
function ToItems() {
  return (
    <>
      <OpsLink className={form.link} to="/items">
        {shell.sections.items}
      </OpsLink>
      .
    </>
  );
}

function ItemName({ consumable, children }: { consumable: Stock["consumables"][number]; children?: ReactNode }) {
  return (
    <RowHead>
      <WholeWords text={dotsKept(keptWhole(consumable.name))} />
      {consumable.retired && <span className={styles.retired}>{copy.retired}</span>}
      {children}
    </RowHead>
  );
}

/** One place: each item's figure, its soonest expiry and when it was last counted. */
export type Narrowing = "all" | "short" | "expiring";

/** Whether the item's soonest lot at the place expires within the warning's days, or has. */
function expiringSoon(stock: Stock, holding: Holding | undefined): boolean {
  const soonest = holding?.lots.find((lot) => lot.expires_on !== null)?.expires_on ?? null;
  return soonest !== null && soonest <= addDays(stock.today, stock.expiry_warning_days);
}

/** The place's items narrowed one way: every one, those low or out (or below zero), or those expiring soon. */
function narrowed(stock: Stock, place: string, narrowing: Narrowing): Consumable[] {
  if (narrowing === "all") return [...stock.consumables];
  if (narrowing === "short") return stock.consumables.filter((each) => stateOf(stock, each, place) !== null);
  return stock.consumables.filter((each) => expiringSoon(stock, holdingOf(stock, each.code, place)));
}

/** The chips that narrow a place's items, each with how many it holds. */
export function NarrowChips(props: {
  stock: Stock;
  place: string;
  narrowing: Narrowing;
  onNarrow: (narrowing: Narrowing) => void;
}) {
  const { stock, place } = props;
  return (
    <div role="radiogroup" aria-label={copy.narrow.label} className={styles.narrowChips}>
      {(["all", "short", "expiring"] as const).map((each) => (
        <ToggleButton
          key={each}
          asRadio
          filled
          pressed={props.narrowing === each}
          count={narrowed(stock, place, each).length}
          onClick={() => {
            props.onNarrow(each);
          }}
        >
          {copy.narrow[each]}
        </ToggleButton>
      ))}
    </div>
  );
}

/** How a place's items are narrowed above them: a chip's way, and the words an item's name holds. */
export interface Narrowed {
  readonly narrowing: Narrowing;
  readonly found: string;
}

function OnePlace({ stock, place, narrowing, found }: { stock: Stock; place: string } & Narrowed) {
  const year = Number(stock.today.slice(0, 4));
  const shown = narrowed(stock, place, narrowing).filter((each) =>
    each.name.toLowerCase().includes(found.trim().toLowerCase()),
  );
  return shown.length === 0 ? (
    <EmptyState look="panel" line={copy.narrow.none} />
  ) : (
    <PlaceTable stock={stock} place={place} shown={shown} year={year} />
  );
}

/** A phone row's end: the amount in the plain ink, a state in its own tone. */
const endToneOf = (state: ReturnType<typeof stateOf>): EndTone => {
  if (state === null) return "plain";
  return state.tone === "error" ? "error" : "warning";
};

/**
 * An item's phone row in a place: its state, or Enough, at the end, else what it holds; beneath, what it holds where the
 * end is a word, the level it is low at, and its soonest lot and last count.
 */
function phoneRowOf(stock: Stock, place: string, year: number, consumable: Consumable) {
  const held = holdingOf(stock, consumable.code, place);
  const state = stateOf(stock, consumable, place);
  const enough = isEnough(stock, consumable, place);
  const level = reorderAt(stock, consumable, place);
  const soonest = held?.lots.find((lot) => lot.expires_on !== null)?.expires_on ?? null;
  const counted = held?.counted_at ?? null;
  const amount = copy.held(held?.quantity ?? 0, consumable);
  const word = state?.word ?? (enough ? copy.enough : null);
  return {
    key: consumable.code,
    title: dotsKept(keptWhole(consumable.name)),
    meta: [
      word === null ? null : amount,
      level === null ? null : copy.phone.reorderAt(copy.level(level, consumable.unit)),
      (held?.reserved ?? 0) > 0 ? copy.reserved(held?.reserved ?? 0) : null,
      soonest === null ? null : copy.phone.expires(listDate(soonest, year)),
      countedWords(counted, year),
    ]
      .filter((part) => part !== null)
      .join(" · "),
    end: word ?? amount,
    endTone: endToneOf(state),
  };
}

/** When it was last counted, in words, where it has no column. */
const countedWords = (counted: string | null, year: number): string =>
  counted === null ? copy.phone.notCounted : copy.phone.counted(listDate(indiaDate(counted), year));

/** On a small laptop, an item's last count stands beneath its name, and what it is low at beneath what is held. */
const GIVEN_WAY = "first";

/** What an item is reordered at, once it has no column: a dash where the place keeps no level for it. */
function ReorderLine({ level, unit }: { level: number | null; unit: string }) {
  return (
    <CellDetail once={GIVEN_WAY}>
      {level === null ? (
        <>
          {copy.columns.reorderAt} <NoValue />
        </>
      ) : (
        copy.phone.reorderAt(copy.level(level, unit))
      )}
    </CellDetail>
  );
}

/** The place's items, each column sorting: an item's state, its soonest lot and its last count. */
function PlaceTable({ stock, place, shown, year }: { stock: Stock; place: string; shown: Consumable[]; year: number }) {
  const holding = (consumable: Consumable) => holdingOf(stock, consumable.code, place);
  const view = useTableView(shown, [
    { label: copy.consumable, sort: (each: Consumable) => each.name },
    { label: copy.columns.held, sort: (each: Consumable) => holding(each)?.quantity ?? 0, figure: true },
    {
      label: copy.columns.reorderAt,
      sort: (each: Consumable) => reorderAt(stock, each, place) ?? -1,
      figure: true,
      givesWay: GIVEN_WAY,
    },
    { label: copy.columns.status, sort: (each: Consumable) => stateOf(stock, each, place)?.word ?? "" },
    {
      label: copy.columns.expires,
      sort: (each: Consumable) => holding(each)?.lots.find((lot) => lot.expires_on !== null)?.expires_on ?? "",
    },
    {
      label: copy.columns.counted,
      sort: (each: Consumable) => holding(each)?.counted_at ?? "",
      givesWay: GIVEN_WAY,
    },
  ]);
  const phone = useIsPhone();
  if (phone) {
    return (
      <ViewRows
        rows={view.shown}
        label={copy.onHand}
        row={(consumable) => phoneRowOf(stock, place, year, consumable)}
      />
    );
  }
  return (
    <>
      <SortOnce view={view} />
      <Table className={styles.onePlace}>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((consumable) => {
            const held = holding(consumable);
            const counted = held?.counted_at ?? null;
            const level = reorderAt(stock, consumable, place);
            return (
              <tr key={consumable.code}>
                <ItemName consumable={consumable}>
                  <CellDetail once={GIVEN_WAY}>{countedWords(counted, year)}</CellDetail>
                </ItemName>
                <td className={FIGURE}>
                  {copy.held(held?.quantity ?? 0, consumable)}
                  {(held?.reserved ?? 0) > 0 && (
                    <span className={styles.reserved}>{copy.reserved(held?.reserved ?? 0)}</span>
                  )}
                  <ReorderLine level={level} unit={consumable.unit} />
                </td>
                <td className={classes(FIGURE, givesWay(GIVEN_WAY))}>
                  {level === null ? <NoValue /> : copy.level(level, consumable.unit)}
                </td>
                <td>
                  <PlaceState stock={stock} consumable={consumable} place={place} />
                </td>
                <Expires stock={stock} holding={held} />
                <td className={givesWay(GIVEN_WAY)}>
                  {counted === null ? copy.neverCounted : listDate(indiaDate(counted), year)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </>
  );
}

/** Every place side by side: each item's figure there. */
function EveryPlace({ stock }: { stock: Stock }) {
  return (
    <Table controls>
      <thead>
        <tr>
          <th scope="col">{copy.consumable}</th>
          {stock.places.map((place) => (
            <th scope="col" key={place.id} className={classes(FIGURE, columnWidth("count"))}>
              {placeName(stock, place.id)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {stock.consumables.map((consumable) => (
          <tr key={consumable.code}>
            <ItemName consumable={consumable} />
            {stock.places.map((place) => (
              <Held key={place.id} stock={stock} consumable={consumable} place={place.id} />
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function OnHand({ stock, place, narrowed }: { stock: Stock; place: string | null; narrowed: Narrowed }) {
  if (stock.consumables.length === 0) {
    return (
      <Note>
        {copy.none} <ToItems />
      </Note>
    );
  }
  return (
    <TableScroll labelledBy="stock-on-hand">
      {place === null ? <EveryPlace stock={stock} /> : <OnePlace stock={stock} place={place} {...narrowed} />}
    </TableScroll>
  );
}
