// The rows of Stock · Places (./PlacesPanel.tsx): each place set in as deep as it sits in the tree, with how many items
// it holds, how those it keeps stand, and when it was last counted. Its name opens its record.

import { Badge } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { ViewRows, type ViewRow } from "@maneman/ui/ListRow";
import { FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { rowId } from "@maneman/ui/target";
import { TextButton } from "@maneman/ui/TextLink";
import { indiaDate, listDate } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import type { Stock } from "../api.ts";
import { stockPlaces as copy } from "../content/stock-places.ts";
import { stock as stockWords } from "../content/stock.ts";
import { useIsPhone } from "../lib/media.ts";
import { statesOf, type Kept, type Place } from "./kept-stock.ts";
import { named } from "./StockForm.tsx";
import styles from "./places-panel.module.css";

const INDENT = [undefined, styles.depth1, styles.depth2, styles.depth3];

/** A place in the list: how deep it sits, and what it keeps. */
export interface PlaceRow {
  readonly place: Place;
  readonly depth: number;
  readonly kept: readonly Kept[];
}

export const areaOf = (place: Place): string | null => (place.kind === "hub" ? place.zone : place.city);

/** How many items it holds any of. */
const itemsHeld = ({ kept }: PlaceRow): number => kept.filter(({ quantity }) => quantity > 0).length;

/** The day it was last counted, by whatever it has held; null where it never was. */
function lastCounted(stock: Stock, place: Place): string | null {
  const last = stock.holdings
    .flatMap((each) => (each.place_id === place.id ? (each.counted_at ?? []) : []))
    .reduce<string | null>((a, b) => (a === null || b > a ? b : a), null);
  return last === null ? null : listDate(indiaDate(last), Number(stock.today.slice(0, 4)));
}

interface Listed {
  readonly stock: Stock;
  readonly rows: readonly PlaceRow[];
  readonly onOpen: (id: string) => void;
}

function PlaceTable({ stock, rows, onOpen, labelledBy }: Listed & { readonly labelledBy: string }) {
  const [place, kind, area] = copy.columns;
  return (
    <TableScroll labelledBy={labelledBy}>
      <Table fixed>
        <thead>
          <tr>
            <th scope="col" className={styles.name}>
              {place}
            </th>
            <th scope="col" className={styles.kind}>
              {kind}
            </th>
            <th scope="col" className={styles.area}>
              {area}
            </th>
            <th scope="col" className={classes(FIGURE, styles.held)}>
              {copy.itemsHeld}
            </th>
            <th scope="col" className={styles.status}>
              {stockWords.columns.status}
            </th>
            <th scope="col" className={styles.counted}>
              {stockWords.columns.counted}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.place.id}>
              <th scope="row" className={form.rowHead}>
                <TextButton
                  compact
                  id={rowId("place", row.place.id)}
                  className={INDENT[Math.min(row.depth, 3)]}
                  aria-label={copy.open(named(stock, row.place))}
                  onClick={() => {
                    onOpen(row.place.id);
                  }}
                >
                  {named(stock, row.place)}
                </TextButton>
              </th>
              <td>{copy.kinds[row.place.kind]}</td>
              <td>{areaOf(row.place)}</td>
              <td className={FIGURE}>{itemsHeld(row)}</td>
              <td>
                <span className={styles.states}>
                  {statesOf(row.kept).map(({ state, count }) => (
                    <Badge key={state.need} tone={state.tone}>
                      {stockWords.standing([{ word: state.word, count }])}
                    </Badge>
                  ))}
                </span>
              </td>
              <td>{lastCounted(stock, row.place) ?? stockWords.neverCounted}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** A phone's row, set in as the tree is, the most pressing of its states at the end. */
function phoneRow({ stock, onOpen }: Listed, row: PlaceRow): ViewRow {
  const { place } = row;
  const counted = lastCounted(stock, place);
  const [first] = statesOf(row.kept);
  const line = classes(styles.line, INDENT[Math.min(row.depth, 3)]);
  return {
    key: place.id,
    id: rowId("place", place.id),
    title: <span className={line}>{named(stock, place)}</span>,
    meta: (
      <span className={line}>
        {keptWhole(
          dotted(
            copy.kinds[place.kind],
            areaOf(place),
            stockWords.items(itemsHeld(row)),
            counted === null ? stockWords.phone.notCounted : stockWords.phone.counted(counted),
          ),
        )}
      </span>
    ),
    ...(first === undefined
      ? {}
      : {
          end: stockWords.standing([{ word: first.state.word, count: first.count }]),
          endTone: first.state.tone === "error" ? ("error" as const) : ("warning" as const),
        }),
    onClick: () => {
      onOpen(place.id);
    },
  };
}

/** The places given, as a table, or on a phone as rows. */
export function PlaceRows({
  label,
  labelledBy,
  ...listed
}: Listed & { readonly label: string; readonly labelledBy: string }) {
  if (useIsPhone()) return <ViewRows rows={listed.rows} label={label} row={(row) => phoneRow(listed, row)} />;
  return <PlaceTable {...listed} labelledBy={labelledBy} />;
}

/** Puts focus on a place's row as its drawer closes: the row moves as a place closes or opens, or is folded away. */
export function focusRow(id: string): void {
  const row = document.getElementById(rowId("place", id));
  const fold = row?.closest("details");
  const seen = fold?.open === false ? fold.querySelector("summary") : row;
  seen?.focus({ preventScroll: true });
}
