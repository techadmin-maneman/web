// Money · Payments: Finance's ledger. Every payment over the days chosen, the newest first, found by client or
// reference, with where Books stands with each, and the whole list saved as a CSV; and the payment links still unpaid
// (src/domain/money/payment-ledger.ts).

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { NoValue } from "@maneman/ui/NoValue";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { plainDate } from "@maneman/web-kit/plain-date";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { classes } from "@maneman/ui/classes";
import {
  ACTIONS,
  CellDetail,
  type ColumnWidth,
  columnWidth,
  FIGURE,
  givesWay,
  type GivesWay,
  RowHead,
  RowOpener,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { useLoad, type Loaded } from "@maneman/ui/useLoad";
import { addDays, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { DateRange } from "@maneman/ui/DateRange";
import type { DayRange } from "@maneman/ui/calendar-days";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { sumOf } from "@maneman/web-kit/figures";
import { roundRupees, rupees } from "@maneman/web-kit/money";
import { type ReactNode, useCallback, useState } from "react";
import { PageActions, useHeaderSub, SUB_WAITS } from "../frame/PageHead.tsx";
import { useCity } from "../lib/city.ts";
import { MoneyFigures } from "./MoneyFigures.tsx";
import { RefundPayment } from "../clients/index.ts";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import form from "@maneman/ui/forms.module.css";
import { firstShown } from "../content/common.ts";
import { ledger as copy } from "../content/ledger.ts";
import { BooksState, booksWords } from "../lib/BooksBadge.tsx";
import { csvText } from "../lib/csv.ts";
import { saveFile } from "../lib/save-file.ts";
import styles from "./ledger.module.css";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { ledgerApi, type Ledger } from "./ledger-api.ts";
import { PaymentDrawer } from "./PaymentDrawer.tsx";
import { apiNow } from "@maneman/web-kit/clock";
import { WaitingAction } from "../lib/PanelWaits.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

type Payment = Ledger["payments"][number];
type Link = Ledger["unpaid_links"][number];

const dayOf = (at: string) => indiaDate(at);
/** A cell with nothing in it, such as a client erased since: empty in the CSV, NoValue in the table. */
const GAP = "";
const nameOf = (row: { person: { name: string } | null }) => row.person?.name ?? GAP;
const wordOf = (words: Readonly<Record<string, string | undefined>>, key: string | null) =>
  key === null ? GAP : (words[key] ?? key);

/** How much of the payment is on its way back, in paise: nothing of one that took no money, whatever its visit owes. */
const onItsWay = (row: Payment) => (row.captured_at === null ? 0 : row.refunds.given_back - row.refunded_amount);

/** A payment's cells, as the table shows them and the CSV keeps them, the sum on its way apart. */
const cellsOf = (row: Payment): string[] => [
  plainDate(dayOf(row.created_at)),
  row.reference ?? GAP,
  nameOf(row),
  wordOf(copy.kinds, row.kind),
  wordOf(copy.methods, row.method),
  rupees(row.amount),
  row.refunded_amount === 0 ? GAP : rupees(row.refunded_amount),
  onItsWay(row) > 0 ? copy.payments.refundProcessing : wordOf(copy.statuses, row.status),
  booksWords(row.books),
];

const FIGURES = new Set([5, 6]);

/** What a column sorts by: the date and the amount as themselves, the rest by their words. */
function sortOf(at: number): (row: Payment) => string | number {
  if (at === 0) return (row) => row.created_at;
  if (at === 5) return (row) => row.amount;
  return (row) => cellsOf(row)[at] ?? "";
}

/** The payments' columns by what each holds: the date, the reference, the client, what it was for, the method, the
 * amount and what was refunded, its state, and where Books stands with it. */
const PAYMENT_WIDTHS: readonly (ColumnWidth | undefined)[] = [
  "count",
  "amount",
  undefined,
  undefined,
  "count",
  "short",
  "count",
  "count",
  undefined,
];

/**
 * The payments' columns that give way as the table narrows, each to the column before it; the client, on the narrowest,
 * beneath the date with what the payment was for. Never In the books, whose badge is a column of its own at every width.
 */
const PAYMENTS_GIVE_WAY: Readonly<Partial<Record<number, GivesWay>>> = {
  1: "early",
  2: "third",
  3: "second",
  4: "first",
  6: "first",
};

/** Of those, the column named where it stands: its value alone would not say what it is. */
const REFUNDED = 6;

/** The links' columns: when it was made, the reference, the client, the amount and its state. */
const LINK_WIDTHS: readonly (ColumnWidth | undefined)[] = ["short", "amount", undefined, "amount", "state"];

/** What the payments that match came to: one that failed, or is not taken yet, took nothing. */
const PAYMENT_TOTALS: Readonly<Partial<Record<number, (rows: readonly Payment[]) => string>>> = {
  5: (rows) => roundRupees(sumOf(rows, (row) => (row.captured_at === null ? 0 : row.amount))),
  6: (rows) => roundRupees(sumOf(rows, (row) => row.refunded_amount)),
};

const COLUMNS: readonly Column<Payment>[] = copy.payments.columns.map((label, at) => ({
  label,
  figure: FIGURES.has(at),
  width: PAYMENT_WIDTHS[at],
  givesWay: PAYMENTS_GIVE_WAY[at],
  sort: sortOf(at),
  ...(PAYMENT_TOTALS[at] === undefined ? {} : { total: PAYMENT_TOTALS[at] }),
  ...(at === 7 || at === 8 ? { choice: (row: Payment) => cellsOf(row)[at] ?? "" } : {}),
}));

const CLIENT = 2;
const FOR = 3;
const METHOD = 4;

/** The Status column, a state in its tone, and In the books, the reason Books does not have it yet in its own. */
const STATUS = 7;
const BOOKS = 8;
/** The API gives a state as words, so one it adds is grey until the map has it. */
const STATUS_TONES: Readonly<Record<string, BadgeTone | undefined>> = STATE_TONES.payment;

/** A cell as the table shows it: a state as a badge, a gap as NoValue, the rest as the CSV words it. */
function shown(row: Payment, at: number, words: string): ReactNode {
  if (at === BOOKS) return <BooksState books={row.books} />;
  if (words === GAP) return <NoValue />;
  if (at === STATUS && onItsWay(row) > 0) {
    return (
      <>
        <Badge tone={STATE_TONES.refund.created}>{words}</Badge>
        <CellDetail>{rupees(onItsWay(row))}</CellDetail>
      </>
    );
  }
  if (at === STATUS) return <Badge tone={STATUS_TONES[row.status] ?? "neutral"}>{words}</Badge>;
  return words;
}

/**
 * The next column's value, beneath this one's once that column has given way: beneath the client, what it was for with
 * its method, whose own column has gone by then. The client goes beneath the date (BeneathDate), not the reference.
 */
function NextBeneath({ cells, at }: { readonly cells: readonly string[]; readonly at: number }) {
  const words = at === CLIENT ? dotted(cells[FOR], cells[METHOD]) : (cells[at + 1] ?? GAP);
  const once = PAYMENTS_GIVE_WAY[at + 1];
  if (once === undefined || words === GAP || at + 1 === CLIENT) return null;
  return (
    <CellDetail once={once} name={at + 1 === REFUNDED ? copy.payments.columns[REFUNDED] : undefined}>
      {keptWhole(words)}
    </CellDetail>
  );
}

/** On the narrowest table, beneath the date and the reference: the client, and what they paid for and how. */
function BeneathDate({ cells }: { readonly cells: readonly string[] }) {
  const client = cells[CLIENT] ?? GAP;
  return (
    <>
      {client !== GAP && (
        <CellDetail once="third">
          <span className={styles.beneathDate}>{client}</span>
        </CellDetail>
      )}
      <CellDetail once="third">
        <span className={styles.beneathWrap}>{dotted(cells[FOR], cells[METHOD])}</span>
      </CellDetail>
    </>
  );
}

const NO_PAYMENTS: readonly Payment[] = [];

/**
 * The days' payments, under one row of tools: the search and the states the table narrows by, and the days it reads,
 * which stay in place as a new choice of days is read.
 */
function Payments({ loaded, retry, days }: { loaded: Loaded<Ledger>; retry: () => void; days: ReactNode }) {
  const ledger = loaded.state === "loaded" ? loaded.value : null;
  const view = useTableView(ledger?.payments ?? NO_PAYMENTS, COLUMNS, {
    search: (row) => `${nameOf(row)} ${row.reference ?? ""}`,
  });
  return (
    <Panel titleId="ledger-payments" title={copy.payments.title}>
      <Narrowing view={view} label={copy.narrow} search={copy.find}>
        {days}
      </Narrowing>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {ledger !== null && (
        <>
          {ledger.more && <Note>{copy.payments.more(ledger.payments.length)}</Note>}
          <PaymentsTable view={view} whole={!ledger.more} />
          <TableEnd view={view} empty={copy.noneInRange} />
        </>
      )}
    </Panel>
  );
}

/** One payment: its date opens it, read only. */
function PaymentRow({ row, onOpen }: { row: Payment; onOpen: (row: Payment) => void }) {
  const cells = cellsOf(row);
  const [date, ...rest] = cells;
  return (
    <tr>
      <th scope="row">
        <RowOpener
          onOpen={() => {
            onOpen(row);
          }}
        >
          {date}
          {row.reference !== null && <VisuallyHidden>{` ${row.reference}`}</VisuallyHidden>}
        </RowOpener>
        <NextBeneath cells={cells} at={0} />
        <BeneathDate cells={cells} />
      </th>
      {rest.map((cell, at) => (
        <td
          key={copy.payments.columns[at + 1]}
          className={classes(
            FIGURES.has(at + 1) && FIGURE,
            at + 1 === CLIENT && styles.client,
            at + 1 === FOR && styles.for,
            givesWay(PAYMENTS_GIVE_WAY[at + 1]),
          )}
        >
          {shown(row, at + 1, cell)}
          <NextBeneath cells={cells} at={at + 1} />
        </td>
      ))}
      {/* Finance give back what is left of a payment here, without opening the client's page. */}
      <td className={ACTIONS}>
        <RefundPayment
          entry={row}
          name={row.person?.name}
          titleId="ledger-payments"
          inFull={row.kind === "advance"}
          listed
        />
      </td>
    </tr>
  );
}

/** `whole`: every payment of the days is listed; a list cut short has no total, which would leave out the rest. */
function PaymentsTable({ view, whole }: { view: TableView<Payment>; whole: boolean }) {
  const [opened, setOpened] = useState<Payment | null>(null);
  return (
    <>
      <TableScroll labelledBy="ledger-payments">
        <Table className={styles.payments}>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.payments.refund}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((row) => (
              <PaymentRow key={row.id} row={row} onOpen={setOpened} />
            ))}
          </tbody>
          {whole && <TableTotal view={view} label={copy.payments.total} after={1} />}
        </Table>
      </TableScroll>
      {opened !== null && (
        <PaymentDrawer
          payment={opened}
          cells={cellsOf(opened).map((words, at) => shown(opened, at, words))}
          date={plainDate(dayOf(opened.created_at))}
          onDismiss={() => {
            setOpened(null);
          }}
        />
      )}
    </>
  );
}

function linkState(link: Link, now: number): string {
  if (link.refused_at !== null) return copy.links.states.refused;
  if (link.closes_at !== null && Date.parse(link.closes_at) <= now) return copy.links.states.closed;
  return link.sent_at === null ? copy.links.states.unsent : copy.links.states.sent;
}

/** `whole`: every unpaid link is listed, so the last row can say what they come to. */
function Links({ links, whole }: { links: readonly Link[]; whole: boolean }) {
  const now = apiNow();
  return (
    <Panel titleId="ledger-links" title={copy.links.title}>
      {!whole && <Note>{firstShown(links.length)}</Note>}
      {links.length === 0 ? (
        <EmptyState look="panel" line={copy.links.none} />
      ) : (
        <TableScroll labelledBy="ledger-links">
          <Table>
            <thead>
              <tr>
                {copy.links.columns.map((column, at) => (
                  <th
                    key={column}
                    scope="col"
                    className={classes(at === 3 ? FIGURE : undefined, columnWidth(LINK_WIDTHS[at]))}
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {links.map((link) => (
                <tr key={link.id}>
                  <RowHead>{plainDate(dayOf(link.created_at))}</RowHead>
                  <td>{link.reference ?? <NoValue />}</td>
                  <td>{link.person?.name ?? <NoValue />}</td>
                  <td className={FIGURE}>{rupees(link.amount)}</td>
                  <td>{linkState(link, now)}</td>
                </tr>
              ))}
            </tbody>
            {whole && (
              <tfoot>
                <tr>
                  <RowHead>{copy.links.total}</RowHead>
                  <td />
                  <td />
                  <td className={FIGURE}>{roundRupees(sumOf(links, (link) => link.amount))}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </Table>
        </TableScroll>
      )}
    </Panel>
  );
}

/** A payment's cells in the file: its state says how much is on its way, as the badge does beneath it. */
const filedCells = (row: Payment): string[] =>
  cellsOf(row).map((words, at) => (at === STATUS && onItsWay(row) > 0 ? `${words} ${rupees(onItsWay(row))}` : words));

/** The days' payments as a file: the table's columns, every payment listed, whatever the search. */
function exportCsv(ledger: Ledger) {
  saveFile(
    copy.fileName(ledger.from, ledger.to),
    csvText([copy.payments.columns, ...ledger.payments.map(filedCells)]),
    "text/csv",
  );
}

/** The first and last day the payments are read for, one period on one pill, in the payments' own row of tools. */
function Days(props: { today: string; range: DayRange; onRange: (range: DayRange) => void }) {
  return (
    <DateRange
      whole
      label={copy.between}
      range={props.range}
      max={props.today}
      cleared={lastThirty(props.today)}
      onRange={props.onRange}
    />
  );
}

/** The days the page opens on, and Clear goes back to. */
const lastThirty = (today: string): DayRange => ({ from: addDays(today, -29), to: today });

export function LedgerScreen() {
  const today = todayInIndia(apiNow());
  const { city } = useCity();
  const [range, setRange] = useState(() => lastThirty(today));
  const { from, to } = range;
  const read = useCallback(() => ledgerApi.ledger(from, to <= from ? from : to, city), [from, to, city]);
  const [loaded, retry] = useLoad(read, `ledger ${from} ${to} ${city ?? ""}`);
  useHeaderSub(loaded.state === "loaded" ? copy.counted(loaded.value.from, loaded.value.to) : SUB_WAITS);
  return (
    <div className={form.screen}>
      <MoneyFigures />
      <WaitingAction loaded={loaded} label={copy.export} icon={VERBS.download} />
      {loaded.state === "loaded" && (
        <PageActions>
          <Button
            icon={VERBS.download}
            variant="secondary"
            onClick={() => {
              exportCsv(loaded.value);
            }}
          >
            {copy.export}
          </Button>
        </PageActions>
      )}
      <Payments loaded={loaded} retry={retry} days={<Days today={today} range={range} onRange={setRange} />} />
      {loaded.state === "loaded" && <Links links={loaded.value.unpaid_links} whole={!loaded.value.more_links} />}
    </div>
  );
}
