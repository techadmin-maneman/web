// Usage · Against expected: each technician's consumables beside what their visits were expected to use, a row that
// opens to its items, each in its unit.

import { Badge } from "@maneman/ui/Badge";
import { ExpandedRow, ExpandListRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { CellDetail, FIGURE, givesWay, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { ListTotal, Narrowing, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { classes } from "@maneman/ui/classes";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";
import { usage as copy } from "../content/usage.ts";
import { useIsPhone } from "../lib/media.ts";
import styles from "./usage.module.css";
import { expectedBy, overBy, overOf, overShare, SortedHead, type Item, type Technician } from "./usage-shares.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

/** As the table narrows, how many visits goes beneath the technician's name. */
const VISITS = "third";

const [techHead, visitsHead, expectedHead, usedHead, overHead, shareHead] = copy.technicianColumns;

const TECHNICIAN_COLUMNS: readonly Column<Technician>[] = [
  { label: techHead, sort: (row) => row.name, className: styles.name },
  {
    label: visitsHead,
    sort: (row) => row.visits,
    total: (rows) => quantity(sumOf(rows, (row) => row.visits)),
    figure: true,
    className: styles.visits,
    givesWay: VISITS,
  },
  {
    label: expectedHead,
    sort: (row) => row.expected_value,
    total: (rows) => roundRupees(expectedBy(rows)),
    figure: true,
    className: styles.amount,
  },
  {
    label: usedHead,
    sort: (row) => row.used_value,
    total: (rows) => roundRupees(sumOf(rows, (row) => row.used_value)),
    figure: true,
    className: styles.amount,
  },
  {
    label: overHead,
    sort: overBy,
    total: (rows) => copy.overValue(sumOf(rows, overBy)),
    figure: true,
    className: styles.over,
  },
  {
    label: shareHead,
    sort: (row) => row.over_percent ?? -Infinity,
    total: (rows) => overShare(rows) ?? "",
    figure: true,
    className: styles.share,
  },
];

function TechnicianCells({ technician }: { technician: Technician }) {
  const share = overOf(technician.over_percent);
  return (
    <>
      <td className={classes(FIGURE, givesWay(VISITS))}>{technician.visits}</td>
      <td className={FIGURE}>{roundRupees(technician.expected_value)}</td>
      <td className={FIGURE}>{roundRupees(technician.used_value)}</td>
      <td className={FIGURE}>{copy.overValue(overBy(technician))}</td>
      <td className={FIGURE}>{technician.flagged ? <Badge tone={STATE_TONES.limit.over}>{share}</Badge> : share}</td>
    </>
  );
}

function ItemRow({ item }: { item: Item }) {
  return (
    <ExpandedRow
      head={keptWhole(item.name)}
      cells={
        <>
          <td className={givesWay(VISITS)} />
          <td className={FIGURE}>{copy.amount(item.expected, item.unit)}</td>
          <td className={FIGURE}>{copy.amount(item.used, item.unit)}</td>
          <td className={FIGURE}>{copy.overAmount(item.used - item.expected, item.unit)}</td>
          <td className={FIGURE}>{overOf(item.over_percent)}</td>
        </>
      }
    />
  );
}

/** Beneath a technician's name: how many visits once that column has given way, and that they are flagged. */
function BeneathName({ technician }: { technician: Technician }) {
  return (
    <>
      <CellDetail once={VISITS}>{copy.phone.visits(technician.visits)}</CellDetail>
      {technician.flagged && copy.flagged}
    </>
  );
}

interface TechniciansDrawn {
  readonly view: TableView<Technician>;
  readonly opened: ReturnType<typeof useOpened>;
}

function TechnicianDesk({ view, opened }: TechniciansDrawn) {
  return (
    <TableScroll labelledBy="usage-technicians">
      <Table fixed>
        <SortedHead view={view} />
        {view.shown.map((technician) =>
          // With no item expected or used there is nothing to open.
          technician.items.length === 0 ? (
            <tbody key={technician.technician_id}>
              <tr>
                <RowHead meta={<BeneathName technician={technician} />}>{technician.name}</RowHead>
                <TechnicianCells technician={technician} />
              </tr>
            </tbody>
          ) : (
            <ExpandRows
              key={technician.technician_id}
              {...opened(technician.technician_id)}
              name={technician.name}
              meta={<BeneathName technician={technician} />}
              cells={<TechnicianCells technician={technician} />}
            >
              {technician.items.map((item) => (
                <ItemRow key={item.consumable_code} item={item} />
              ))}
            </ExpandRows>
          ),
        )}
        <TableTotal view={view} />
      </Table>
    </TableScroll>
  );
}

function TechnicianPhone({ view, opened }: TechniciansDrawn) {
  return (
    <>
      <ListRows label={copy.technicians} inPanel>
        {view.shown.map((technician) => {
          const { technician_id: id, name, items } = technician;
          const meta = dotted(
            copy.phone.visits(technician.visits),
            copy.overValue(overBy(technician)),
            technician.over_percent === null ? null : copy.over(technician.over_percent),
            technician.flagged ? copy.flagged : null,
          );
          if (items.length === 0) return <ListRow key={id} title={name} meta={meta} />;
          return (
            <ExpandListRow key={id} {...opened(id)} title={name} meta={meta} label={copy.items(name)}>
              {items.map((item) => (
                <ListRow
                  key={item.consumable_code}
                  title={keptWhole(item.name)}
                  meta={copy.phone.usedOf(copy.amount(item.used, item.unit), copy.amount(item.expected, item.unit))}
                  end={overOf(item.over_percent)}
                  endTone="plain"
                  endFigure={item.over_percent !== null}
                />
              ))}
            </ExpandListRow>
          );
        })}
      </ListRows>
      <ListTotal view={view} />
    </>
  );
}

export function Technicians({ technicians }: { technicians: readonly Technician[] }) {
  const view = useTableView(technicians, TECHNICIAN_COLUMNS, { search: (row) => row.name });
  const drawn = { view, opened: useOpened() };
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      {phone ? <TechnicianPhone {...drawn} /> : <TechnicianDesk {...drawn} />}
      <TableEnd view={view} />
    </>
  );
}
