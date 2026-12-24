// Money › Technician pay (docs/decisions/0122-technician-pay-per-visit.md): a row each technician, as the redesign
// draws it, with their grade, visits by kind and pay; a name opens their lines by city and rate, as the CSV for payroll
// has them. A technician with no grade is named above, as nothing they do is paid, and a visit no rate covered is
// marked, so the gap is seen before anyone is paid.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { Field, Select } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { NoValue } from "@maneman/ui/NoValue";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { Note } from "@maneman/ui/Note";
import { Toast } from "@maneman/ui/Toast";
import { RowHead } from "@maneman/ui/RowHead";
import { classes } from "@maneman/ui/classes";
import { CellDetail, columnWidth, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { SortHeads, TableTotal } from "@maneman/ui/TableTools";
import { type Loaded, useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { rupees, rupeesTyped } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useRef, useState } from "react";
import type { components } from "../api-schema.ts";
import { type TechnicianPay as Pay } from "../api.ts";
import { technicianPay } from "../content/technician-pay.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { PageActions, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { AskFirst } from "../lib/AskFirst.tsx";
import { csvText } from "../lib/csv.ts";
import { saveFile } from "../lib/save-file.ts";
import { useSaid } from "../lib/said.ts";
import { whoWords } from "../lib/who.ts";
import { settingsPath } from "../route.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import styles from "./pay-statement.module.css";
import { technicianPayApi } from "./technician-pay-api.ts";

const copy = technicianPay.statement;

type Line = components["schemas"]["PayStatement"]["lines"][number];
type Payroll = NonNullable<components["schemas"]["PayStatement"]["payroll"]>;
type Kind = Line["kind"];

/** Every kind of visit pay names. */
const KINDS = Object.keys(technicianPay.kinds) as Kind[];

/** The twelve months to today's, newest first, as YYYY-MM. */
function monthsTo(today: string): string[] {
  const [year = 2026, month = 1] = today.split("-").map(Number);
  return Array.from({ length: 12 }, (_, back) => {
    const index = year * 12 + (month - 1) - back;
    return `${String(Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, "0")}`;
  });
}

/** The month's lines as payroll reads them: one row a line, amounts in rupees. */
function statementCsv(lines: readonly Line[]): string {
  return csvText([
    [...copy.columns],
    ...lines.map((line) => [
      line.technician,
      line.city ?? copy.noCity,
      technicianPay.kinds[line.kind],
      String(line.visits),
      line.rate === null ? "" : rupeesTyped(line.rate),
      line.amount === null ? "" : rupeesTyped(line.amount),
    ]),
  ]);
}

/** A technician's month: their visits by kind, their total, and whether a visit went unpriced. */
interface TechnicianMonth {
  readonly id: string;
  readonly name: string;
  readonly lines: readonly Line[];
  readonly visits: (kind: Kind) => number;
  readonly total: number;
  readonly unpriced: boolean;
}

/** The month of each technician the lines name, in the lines' order. */
function byTechnician(lines: readonly Line[]): TechnicianMonth[] {
  const groups = new Map<string, { name: string; lines: Line[] }>();
  for (const line of lines) {
    const group = groups.get(line.technician_id) ?? { name: line.technician, lines: [] };
    group.lines.push(line);
    groups.set(line.technician_id, group);
  }
  return [...groups].map(([id, group]) => ({
    id,
    name: group.name,
    lines: group.lines,
    visits: (kind: Kind) =>
      sumOf(
        group.lines.filter((line) => line.kind === kind),
        (line) => line.visits,
      ),
    total: sumOf(group.lines, (line) => line.amount ?? 0),
    unpriced: group.lines.some((line) => line.rate === null),
  }));
}

/**
 * A technician's grade by its name; the warning where they have none, so nothing they do is paid, in words alone where
 * it is a line beneath their name; a gap for one switched off since, whom the grades no longer list, though the month
 * priced their visits on their grade then.
 */
function GradeCell({ pay, technicianId, beneath = false }: { pay: Pay; technicianId: string; beneath?: boolean }) {
  const technician = pay.technicians.find((each) => each.id === technicianId);
  if (technician === undefined) return <NoValue />;
  const grade = pay.grades.find((each) => each.id === technician.grade_id)?.name;
  if (grade !== undefined) return grade;
  const words = technicianPay.technicians.noGrade;
  return beneath ? <span className={styles.noGrade}>{words}</span> : <Badge tone="warning">{words}</Badge>;
}

const amountOf = (paise: number | null): string => (paise === null ? copy.noRate : rupees(paise));

/** A technician's month line by line, by city, kind and rate, as payroll reads it; a visit no rate covered says so. */
function TechnicianLines({ lines }: { lines: readonly Line[] }) {
  const [city, kind, visits, rate, amount] = copy.lineColumns;
  return (
    <Table className={styles.lines}>
      <thead>
        <tr>
          <th scope="col" className={columnWidth("short")}>
            {city}
          </th>
          <th scope="col">{kind}</th>
          <th scope="col" className={classes(FIGURE, columnWidth("count"))}>
            {visits}
          </th>
          <th scope="col" className={classes(FIGURE, columnWidth("amount"))}>
            {rate}
          </th>
          <th scope="col" className={classes(FIGURE, columnWidth("amount"))}>
            {amount}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={`${line.city ?? ""}-${line.kind}-${String(line.rate)}`}>
            <RowHead>{line.city ?? copy.noCity}</RowHead>
            <td>{technicianPay.kinds[line.kind]}</td>
            <td className={FIGURE}>{line.visits}</td>
            <td className={FIGURE}>{amountOf(line.rate)}</td>
            <td className={FIGURE}>{amountOf(line.amount)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** The kinds the redesign's columns always show, in its order, a month with none of one reading 0 under it. */
const ALWAYS: readonly Kind[] = ["consultation", "service", "first_fit", "replacement"];

/** As the table narrows, a technician's grade stands beneath their name. */
const GRADE = "first";

/** The statement's columns: the technician, their grade, a count for each kind of visit, and what they are paid. */
const columnsFor = (kinds: readonly Kind[]): readonly Column<TechnicianMonth>[] => [
  { label: copy.technician },
  { label: copy.grade, width: "short", givesWay: GRADE },
  ...kinds.map((kind): Column<TechnicianMonth> => ({
    label: copy.kindHeads[kind],
    total: (months) => quantity(sumOf(months, (month) => month.visits(kind))),
    figure: true,
    width: "count",
  })),
  {
    label: copy.amount,
    total: (months) => rupees(sumOf(months, (month) => month.total)),
    figure: true,
    width: "amount",
  },
];

function StatementTable({ lines, pay }: { lines: readonly Line[]; pay: Pay }) {
  const kinds = [
    ...ALWAYS,
    ...KINDS.filter((kind) => !ALWAYS.includes(kind) && lines.some((line) => line.kind === kind)),
  ];
  const view = useTableView(byTechnician(lines), columnsFor(kinds), { page: Number.POSITIVE_INFINITY });
  const [open, setOpen] = useState<string | null>(null);
  const opened = view.shown.find((each) => each.id === open);
  return (
    <>
      <TableScroll labelledBy="pay-statement">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((technician) => (
              <tr key={technician.id}>
                <RowHead>
                  <TextButton
                    compact
                    aria-label={copy.openLabel(technician.name)}
                    onClick={() => {
                      setOpen(technician.id);
                    }}
                  >
                    {technician.name}
                  </TextButton>
                  <CellDetail once={GRADE}>
                    <GradeCell pay={pay} technicianId={technician.id} beneath />
                  </CellDetail>
                </RowHead>
                <td className={givesWay(GRADE)}>
                  <GradeCell pay={pay} technicianId={technician.id} />
                </td>
                {kinds.map((kind) => (
                  <td key={kind} className={FIGURE}>
                    {technician.visits(kind)}
                  </td>
                ))}
                <td className={FIGURE}>
                  {/* Why it falls short, and the amount: one block, so a phone's card keeps the amount at its edge. */}
                  <span className={styles.amount}>
                    {technician.unpriced && <Badge tone="attention">{copy.unpriced}</Badge>}
                    {rupees(technician.total)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <TableTotal view={view} label={copy.totalOf(view.matching)} />
        </Table>
      </TableScroll>
      {opened !== undefined && (
        <FormDrawer
          title={opened.name}
          onClose={() => {
            setOpen(null);
          }}
        >
          <TechnicianLines lines={opened.lines} />
        </FormDrawer>
      )}
    </>
  );
}

/** Technicians with no grade, named above the month in a notice, since nothing they do is paid until they have one. */
function Ungraded({ pay }: { pay: Pay }) {
  const ungraded = pay.technicians.filter((each) => each.grade_id === null);
  if (ungraded.length === 0) return null;
  return (
    <Notice tone="warning">
      {copy.ungraded(ungraded.map((each) => each.name))}{" "}
      <OpsLink to={settingsPath("pay-grades")} className={textLinkLook({ inline: true })}>
        {copy.setGrades}
      </OpsLink>
    </Notice>
  );
}

/**
 * When the month last went to payroll, by whom (none for the monthly run), whose pay was held back, and how many people
 * payroll refused.
 */
function PayrollState({ payroll }: { payroll: Payroll | null }) {
  if (payroll === null) return null;
  const words = copy.payroll;
  const by = payroll.sent_by === "cron" ? null : whoWords(payroll.sent_by);
  const refused = payroll.refused > 0;
  return (
    <Notice tone={refused ? "warning" : "info"}>
      {words.sent(payroll.sent_at, by)}
      {refused && <> {words.refused(payroll.refused)}</>}
      {payroll.without_rate.length > 0 && <> {words.withoutRate(payroll.without_rate)}</>}
      {payroll.not_in_frappe.length > 0 && <> {words.notInFrappe(payroll.not_in_frappe)}</>}
    </Notice>
  );
}

/** The month shown, of the twelve to today's. */
function MonthPick(props: { months: readonly string[]; month: string; onMonth: (month: string) => void }) {
  return (
    <Field label={copy.month} labelHidden className={styles.month}>
      {(control) => (
        <Select
          {...control}
          pill
          width="choice"
          value={props.month}
          onChange={(event) => {
            props.onMonth(event.target.value);
          }}
        >
          {props.months.map((each) => (
            <option key={each} value={each}>
              {copy.monthName(each)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/**
 * Send to payroll for the month, asked first with who it pays and how much; it cannot be sent until those are in. A
 * refusal is said in the question, which stays open: so are the people payroll refused, who are sent again from it.
 */
function SendToPayroll(props: {
  readonly month: string;
  readonly statement: Loaded<components["schemas"]["PayStatement"]>;
  readonly onRetry: () => void;
  /** The API has taken the send, `whole` where payroll refused nobody. */
  readonly onSent: (whole: boolean) => void;
}) {
  const { month, statement } = props;
  const [open, setOpen] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [sending, once] = useOneAtATime();
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  const send = () =>
    once(async () => {
      setRefusal(null);
      const answer = await technicianPayApi.sendToPayroll(month);
      if (!answer.ok) {
        setRefusal(answer.status === 503 ? copy.payroll.off : errorText(technicianPay.errors, answer));
        return;
      }
      const { refused } = answer.body;
      if (refused > 0) setRefusal(copy.payroll.refused(refused));
      else close();
      props.onSent(refused === 0);
    });
  return (
    <>
      <Button
        icon={ACTION_ICONS.send}
        variant="primary"
        size="control"
        ref={button}
        onClick={() => {
          setRefusal(null);
          setOpen(true);
        }}
      >
        {copy.payroll.send}
      </Button>
      {open && (
        <AskFirst
          title={copy.payroll.ask(copy.monthName(month))}
          act={copy.payroll.sendMonth(copy.monthName(month))}
          busy={sending}
          waits={statement.state !== "loaded"}
          refusal={refusal}
          onAct={() => void send()}
          onClose={close}
        >
          {statement.state === "loading" && <PanelLoading />}
          {statement.state === "failed" && <PanelFailed onRetry={props.onRetry} requestId={statement.requestId} />}
          {statement.state === "loaded" && <Note>{coveredBy(statement.value.lines)}</Note>}
        </AskFirst>
      )}
    </>
  );
}

/** Whom a month's lines pay and how much: "3 technicians · Rs. 1,24,800". */
const coveredBy = (lines: readonly Line[]): string =>
  copy.payroll.covers(copy.totalOf(byTechnician(lines).length), rupees(sumOf(lines, (line) => line.amount ?? 0)));

const LOADING = { state: "loading" } as const;

export function PayStatement({ pay }: { pay: Pay }) {
  const months = monthsTo(pay.today);
  // A month's pay is drawn up once it has ended, so the last one is shown first.
  const [month, setMonth] = useState(months[1] ?? pay.today.slice(0, 7));
  const load = useCallback(() => technicianPayApi.payStatement(month), [month]);
  const [loaded, retry] = useLoad(load);
  // The month shown before stays while the next is read: a month is never sent or saved on another's
  // figures.
  const ofMonth = loaded.state === "loaded" && loaded.value.month !== month ? LOADING : loaded;
  useHeaderSub(copy.monthHead(month, month === months[0]));
  const lines = loaded.state === "loaded" ? loaded.value.lines : [];
  const ownLines = ofMonth.state === "loaded" ? ofMonth.value.lines : [];
  // Kept in its place while a month loads, so the page's head does not move beneath a finger.
  const downloads = ofMonth.state === "loading" || ownLines.length > 0;
  // A month goes to payroll once it has ended, by Finance who may send everyone's.
  const maySend = useAccess().mayCall("POST /api/technician-pay/send-to-payroll") && month !== months[0];
  const [said, say] = useSaid();
  const pick = (picked: string) => {
    say(null);
    setMonth(picked);
  };
  return (
    <>
      {(downloads || maySend) && (
        <PageActions>
          {maySend && (
            <SendToPayroll
              month={month}
              statement={ofMonth}
              onRetry={retry}
              onSent={(whole) => {
                say(whole ? copy.payroll.sentNow : null);
                retry();
              }}
            />
          )}
          {downloads && (
            <Button
              icon={ACTION_ICONS.download}
              variant="outline"
              size="control"
              disabled={ownLines.length === 0}
              onClick={() => {
                saveFile(copy.fileName(month), statementCsv(ownLines), "text/csv");
              }}
            >
              {copy.download}
            </Button>
          )}
        </PageActions>
      )}
      <Ungraded pay={pay} />
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <PayrollState payroll={loaded.state === "loaded" ? loaded.value.payroll : null} />
      <Panel
        titleId="pay-statement"
        className={styles.statement}
        title={copy.title}
        actions={<MonthPick months={months} month={month} onMonth={pick} />}
      >
        {loaded.state === "loading" && <PanelLoading />}
        {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        {loaded.state === "loaded" &&
          (lines.length === 0 ? (
            <EmptyState look="panel" line={copy.none} />
          ) : (
            <StatementTable lines={lines} pay={pay} />
          ))}
      </Panel>
    </>
  );
}
