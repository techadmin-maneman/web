// Partner commission, under Finance (docs/decisions/0124-partner-statements.md): for a month, what each partner's
// fitted friends earned it, less what refunds took back, what was paid and what is still owed. Each row downloads the
// statement sent to the partner, records the month's payment from the payout tool, or deletes one recorded by
// mistake; the month's file goes to the payout tool.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { Button, RowButton } from "@maneman/ui/Button";
import { Field, Select } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { ACTIONS, CellDetail, columnWidth, givesWay, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { classes } from "@maneman/ui/classes";
import { useLoad } from "@maneman/ui/useLoad";
import { fullMonth, shortDate } from "@maneman/web-kit/dates";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { areaWhole, keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState, type ReactNode } from "react";
import { type PartnerStatement, type PartnerStatements } from "../api.ts";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { partnerCommission } from "../content/partner-commission.ts";
import { useAccess } from "../lib/access.ts";
import { saveFile } from "../lib/save-file.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { monthCsv, statementCsv } from "./partner-commission-csv.ts";
import { PayoutForm } from "./PayoutForm.tsx";
import styles from "./partner-commission.module.css";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { partnerCommissionApi } from "./partner-commission-api.ts";
import { NoValue } from "@maneman/ui/NoValue";

const copy = partnerCommission;
const columns = copy.columns;

/** An amount, one below nothing with a minus before it. */
const signed = (paise: number): string => (paise < 0 ? `−${rupees(-paise)}` : rupees(paise));

/** An amount, or NoValue for none. */
const amountOf = (paise: number): ReactNode => (paise === 0 ? <NoValue /> : signed(paise));

/** The month before a month, "YYYY-MM". */
function monthBefore(month: string): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return number === 1 ? `${String(year - 1)}-12` : `${String(year)}-${String(number - 1).padStart(2, "0")}`;
}

/** Every month from the first partner's to this one, newest first. */
function monthsOf(statements: PartnerStatements): string[] {
  const months: string[] = [];
  for (let month = statements.this_month; month >= statements.first_month; month = monthBefore(month))
    months.push(month);
  return months;
}

/** What is open beneath a partner's row. */
type Acting = { readonly id: string; readonly kind: "pay" | "delete" } | null;

interface RowProps {
  readonly statements: PartnerStatements;
  readonly mayPay: boolean;
  readonly acting: Acting;
  readonly onAct: (acting: Acting) => void;
  readonly onDone: (statements: PartnerStatements, said: string) => void;
}

function StatementActions({
  statement,
  statements,
  mayPay,
  acting,
  onAct,
}: { statement: PartnerStatement } & RowProps) {
  const act = (kind: NonNullable<Acting>["kind"]) => {
    onAct({ id: statement.channel_id, kind });
  };
  const offer = (kind: NonNullable<Acting>["kind"], icon: string, words: string, label: string) => (
    <RowButton
      icon={icon}
      aria-label={label}
      disabled={acting !== null}
      onClick={() => {
        act(kind);
      }}
    >
      {words}
    </RowButton>
  );
  return (
    <td className={ACTIONS}>
      <RowActions>
        <RowButton
          icon={ACTION_ICONS.download}
          aria-label={copy.statementLabel(statement.name)}
          onClick={() => {
            saveFile(
              copy.statementName(statement.code, statements.month),
              statementCsv(statement, fullMonth(statements.month)),
              "text/csv",
            );
          }}
        >
          {copy.statement}
        </RowButton>
        {mayPay &&
          statements.month < statements.this_month &&
          statement.payout === null &&
          offer("pay", ACTION_ICONS.wallet, copy.record, copy.recordLabel(statement.name))}
        {mayPay &&
          statement.payout !== null &&
          offer("delete", ACTION_ICONS.trash, copy.deletePayment, copy.deletePaymentLabel(statement.name))}
      </RowActions>
    </td>
  );
}

/** Beneath a partner's row, what its action opened. */
function StatementActingRow({
  statement,
  statements,
  acting,
  onAct,
  onDone,
}: { statement: PartnerStatement } & RowProps) {
  if (acting?.id !== statement.channel_id) return null;
  const cancel = () => {
    onAct(null);
  };
  return (
    <FormDrawer title={statement.name} onClose={cancel}>
      {acting.kind === "pay" ? (
        <PayoutForm
          statement={statement}
          month={statements.month}
          monthName={fullMonth(statements.month)}
          today={statements.today}
          maxAmount={statements.max_amount}
          onDone={(next) => {
            onDone(next, copy.done.recorded);
          }}
          onCancel={cancel}
        />
      ) : (
        <DeleteAction
          name={copy.paymentTo(statement.name, fullMonth(statements.month))}
          send={() => partnerCommissionApi.deletePartnerPayout(statement.channel_id, statements.month)}
          refusal={(refused) => errorText(copy.errors, { code: refused, fields: [] })}
          onDeleted={(next) => {
            onDone(next, copy.done.deleted);
          }}
          onCancel={cancel}
        />
      )}
    </FormDrawer>
  );
}

/** As the table narrows: a payment's reference beneath what was paid, the fits beneath the partner and what was taken
 * back beneath what was earned, then what was paid beneath the partner. */
const REFERENCE = "early";
const FITS = "first";
const TAKEN_BACK = "first";
const PAID = "second";

function StatementRows({ statement, ...row }: { statement: PartnerStatement } & RowProps) {
  const { payout } = statement;
  const paid = payout === null ? null : copy.paid(rupees(payout.amount), shortDate(payout.paid_on));
  return (
    <>
      <tr>
        <th scope="row" className={styles.name}>
          {areaWhole(statement.name)}
          <CellDetail once={FITS} name={columns.fitted}>
            {statement.fitted}
          </CellDetail>
          {payout !== null && (
            <>
              <CellDetail once={PAID} name={columns.paid}>
                {paid}
              </CellDetail>
              <CellDetail once={PAID}>
                <span className={styles.reference}>{payout.reference}</span>
              </CellDetail>
            </>
          )}
        </th>
        <td className={classes(styles.figure, givesWay(FITS))}>{statement.fitted}</td>
        <td className={styles.figure}>
          {amountOf(statement.earned)}
          {statement.taken_back_amount > 0 && (
            <CellDetail once={TAKEN_BACK} name={columns.takenBack.replace(" ", "\u00a0")}>
              {keptWhole(rupees(statement.taken_back_amount))}
            </CellDetail>
          )}
        </td>
        <td className={classes(styles.figure, givesWay(TAKEN_BACK))}>{amountOf(statement.taken_back_amount)}</td>
        <td className={styles.figure}>{amountOf(statement.due)}</td>
        <td className={classes(styles.figure, givesWay(PAID))}>
          {paid ?? <NoValue />}
          {payout !== null && (
            <CellDetail once={REFERENCE}>
              <span className={styles.reference}>{payout.reference}</span>
            </CellDetail>
          )}
        </td>
        <td className={givesWay(REFERENCE)}>{payout?.reference ?? <NoValue />}</td>
        <td className={styles.figure}>{amountOf(statement.owed)}</td>
        <StatementActions statement={statement} {...row} />
      </tr>
      <StatementActingRow statement={statement} {...row} />
    </>
  );
}

const COLUMNS: readonly Column<PartnerStatement>[] = [
  { label: columns.partner, sort: (row) => row.name },
  {
    label: columns.fitted,
    sort: (row) => row.fitted,
    total: (rows) => quantity(sumOf(rows, (row) => row.fitted)),
    figure: true,
    width: "count",
    givesWay: FITS,
  },
  {
    label: columns.earned,
    sort: (row) => row.earned,
    total: (rows) => signed(sumOf(rows, (row) => row.earned)),
    figure: true,
    width: "short",
  },
  {
    label: columns.takenBack,
    sort: (row) => row.taken_back_amount,
    total: (rows) => signed(sumOf(rows, (row) => row.taken_back_amount)),
    figure: true,
    width: "short",
    givesWay: TAKEN_BACK,
  },
  {
    label: columns.due,
    sort: (row) => row.due,
    total: (rows) => signed(sumOf(rows, (row) => row.due)),
    figure: true,
    width: "short",
  },
  {
    label: columns.paid,
    sort: (row) => row.payout?.amount ?? -1,
    total: (rows) => signed(sumOf(rows, (row) => row.payout?.amount ?? 0)),
    figure: true,
    width: "amount",
    givesWay: PAID,
  },
  { label: columns.reference, sort: (row) => row.payout?.reference ?? "", width: "short", givesWay: REFERENCE },
  {
    label: columns.owed,
    sort: (row) => row.owed,
    total: (rows) => signed(sumOf(rows, (row) => row.owed)),
    figure: true,
    width: "short",
  },
];

function StatementsTable(row: RowProps) {
  const view = useTableView(row.statements.statements, COLUMNS, { search: (statement) => statement.name });
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="partner-commission">
        <Table controls className={styles.table}>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{columns.actions}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((statement) => (
              <StatementRows key={statement.channel_id} statement={statement} {...row} />
            ))}
          </tbody>
          <TableTotal view={view} after={1} />
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** A month by name, "so far" while it runs. */
const monthWords = (statements: PartnerStatements): string =>
  statements.month === statements.this_month ? copy.soFar(fullMonth(statements.month)) : fullMonth(statements.month);

function MonthChoice({ statements, onMonth }: { statements: PartnerStatements; onMonth: (month: string) => void }) {
  return (
    <Field label={copy.month} labelHidden>
      {(control) => (
        <Select
          {...control}
          pill
          width="choice"
          value={statements.month}
          onChange={(event) => {
            onMonth(event.target.value);
          }}
        >
          {monthsOf(statements).map((month) => (
            <option key={month} value={month}>
              {month === statements.this_month ? copy.soFar(fullMonth(month)) : fullMonth(month)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function PartnerCommission() {
  const [month, setMonth] = useState<string | null>(null);
  const load = useCallback(() => partnerCommissionApi.partnerStatements(month), [month]);
  const [loaded, retry] = useLoad(load);
  /** The month as the last change left it, so the page follows a change without reading it again. */
  const [changed, setChanged] = useState<PartnerStatements | null>(null);
  const [acting, setActing] = useState<Acting>(null);
  const [said, say] = useSaid();
  const mayPay = useAccess().mayCall("POST /api/partner-statements/{id}/payouts");
  // Beside the page's title, the month shown, as the redesign says it: "November 2026, so far" while it runs.
  const shown = changed ?? (loaded.state === "loaded" ? loaded.value : null);
  useHeaderSub(shown === null ? undefined : monthWords(shown));
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const statements = changed ?? loaded.value;
  const row: RowProps = {
    statements,
    mayPay,
    acting,
    onAct: (next) => {
      say(null);
      setActing(next);
    },
    onDone: (next, words) => {
      setActing(null);
      say(words);
      setChanged(next);
    },
  };
  const choose = (next: string) => {
    setChanged(null);
    setActing(null);
    say(null);
    setMonth(next);
  };
  return (
    <Panel
      titleId="partner-commission"
      title={copy.monthTitle}
      actions={
        <>
          <MonthChoice statements={statements} onMonth={choose} />
          {statements.statements.length > 0 && (
            <Button
              icon={ACTION_ICONS.download}
              variant="outline"
              size="control"
              onClick={() => {
                saveFile(copy.downloadName(statements.month), monthCsv(statements.statements), "text/csv");
              }}
            >
              {copy.download}
            </Button>
          )}
        </>
      }
    >
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {statements.statements.length === 0 ? <EmptyState look="panel" line={copy.none} /> : <StatementsTable {...row} />}
    </Panel>
  );
}
