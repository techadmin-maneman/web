// Stock · Labels' table (docs/decisions/0161-pieces-as-units.md): a row each lot, and each batch of pieces labelled
// together, chosen with boxes and printed together, or printed alone from its row. On a phone a row opens its printing.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { ChooseHead, ChooseRow, ChosenPlace, useChoosingRows, type ChoosingRows } from "@maneman/ui/ChosenActions";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { RowHead } from "@maneman/ui/RowHead";
import { SelectionBar } from "@maneman/ui/SelectionBar";
import { ACTIONS, CellDetail, columnWidth, FIGURE, givesWay, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaClock } from "@maneman/web-kit/dates";
import { dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDate } from "@maneman/web-kit/plain-date";
import { stockLabels as copy } from "../content/stock-labels.ts";
import { stock as stockWords } from "../content/stock.ts";
import { useIsPhone } from "../lib/media.ts";
import { type LabelRow, labelledDay, labelsOf } from "./label-rows.ts";

/** As the table narrows, a row's lot stands beneath its item, then the day it was labelled beneath what is held. */
const LOT = "first";
const LABELLED = "second";

const [itemHead, lotHead, expiresHead, labelledHead] = copy.columns;
const COLUMNS: readonly Column<LabelRow>[] = [
  { label: itemHead, sort: (row) => row.item.name, choice: (row) => row.item.name },
  { label: lotHead, sort: (row) => row.lot ?? "", width: "short", givesWay: LOT, under: itemHead },
  { label: expiresHead, sort: (row) => row.expires ?? "9999-12-31", width: "short" },
  { label: stockWords.columns.held, sort: (row) => row.labels, figure: true, width: "short" },
  { label: labelledHead, sort: (row) => row.labelled ?? "", width: "short", givesWay: LABELLED },
];

/** A row as its box and its button name it: two batches of a day are told apart by the hour. */
const nameOf = (row: LabelRow): string => {
  const day = labelledDay(row);
  const labelled = day === null || row.labelled === null ? null : `${copy.labelled(day)}, ${indiaClock(row.labelled)}`;
  return dotted(row.item.name, row.lot, labelled);
};

interface Drawn {
  readonly view: TableView<LabelRow>;
  readonly may: (row: LabelRow) => boolean;
  readonly onPrint: (rows: readonly LabelRow[]) => void;
}

function DeskRow(props: Omit<Drawn, "view"> & { readonly row: LabelRow; readonly choosing: ChoosingRows<LabelRow> }) {
  const { row, choosing, may, onPrint } = props;
  const day = labelledDay(row);
  return (
    <tr>
      <ChooseRow choosing={choosing} row={row} name={nameOf(row)} />
      <RowHead>
        {keptWhole(dotsKept(row.item.name))}
        {row.lot !== null && <CellDetail once={LOT}>{row.lot}</CellDetail>}
      </RowHead>
      <td className={givesWay(LOT)}>{row.lot ?? <NoValue />}</td>
      <td>{row.expires === null ? <NoValue /> : plainDate(row.expires)}</td>
      <td className={FIGURE}>
        {row.held}
        {day !== null && <CellDetail once={LABELLED}>{copy.labelled(day)}</CellDetail>}
      </td>
      <td className={givesWay(LABELLED)}>{day ?? <NoValue />}</td>
      <td className={ACTIONS}>
        {may(row) && (
          <RowActions>
            <RowButton
              icon={ACTION_ICONS.printer}
              aria-label={copy.printRow(nameOf(row))}
              onClick={() => {
                onPrint([row]);
              }}
            >
              {copy.printOne}
            </RowButton>
          </RowActions>
        )}
      </td>
    </tr>
  );
}

function DeskTable({ view, choosing, ...row }: Drawn & { readonly choosing: ChoosingRows<LabelRow> }) {
  return (
    <TableScroll labelledBy="stock-labels">
      <Table controls>
        <thead>
          <tr>
            <ChooseHead choosing={choosing} />
            <SortHeads view={view} />
            <th scope="col" className={columnWidth("fit")}>
              <VisuallyHidden>{copy.printOne}</VisuallyHidden>
            </th>
          </tr>
        </thead>
        <tbody>
          {view.shown.map((each) => (
            <DeskRow key={each.key} {...row} choosing={choosing} row={each} />
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

function PhoneList({ view, may, onPrint }: Drawn) {
  return (
    <ListRows label={copy.title} inPanel>
      {view.shown.map((row) => {
        const day = labelledDay(row);
        return (
          <ListRow
            key={row.key}
            title={keptWhole(dotsKept(row.item.name))}
            meta={keptWhole(
              dotted(
                row.lot,
                row.expires === null ? null : copy.expires(plainDate(row.expires)),
                day === null ? null : copy.labelled(day),
              ),
            )}
            end={row.held}
            chevron={may(row)}
            onClick={
              may(row)
                ? () => {
                    onPrint([row]);
                  }
                : undefined
            }
          />
        );
      })}
    </ListRows>
  );
}

/** `first`: the row chosen as the table opens. `may`: whether the person may print a row's labels. */
export function LabelTable(props: {
  readonly rows: readonly LabelRow[];
  readonly first: string | null;
  readonly may: (row: LabelRow) => boolean;
  readonly onPrint: (rows: readonly LabelRow[]) => void;
}) {
  const { rows, first, may, onPrint } = props;
  const view = useTableView(rows, COLUMNS, { search: (row) => `${row.item.name} ${row.lot ?? ""}` });
  const phone = useIsPhone();
  const choosing = useChoosingRows(
    view.shown,
    (row) => row.key,
    phone || !rows.some(may) ? null : may,
    first === null ? [] : [first],
  );
  const { chosen, selection } = choosing;
  return (
    <>
      <Narrowing view={view} label={copy.findRow} />
      <ChosenPlace count={chosen.length}>
        {chosen.length > 0 && (
          <SelectionBar inPanel count={chosen.length} onClear={selection.clear}>
            <Button
              icon={ACTION_ICONS.printer}
              variant="primary"
              size="control"
              onClick={() => {
                onPrint(chosen);
              }}
            >
              {copy.print(labelsOf(chosen))}
            </Button>
          </SelectionBar>
        )}
      </ChosenPlace>
      {phone ? (
        <PhoneList view={view} may={may} onPrint={onPrint} />
      ) : (
        <DeskTable view={view} choosing={choosing} may={may} onPrint={onPrint} />
      )}
      <TableEnd view={view} />
    </>
  );
}
