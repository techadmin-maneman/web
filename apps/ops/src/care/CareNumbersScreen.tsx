// Customer Care · Care numbers (docs/decisions/0144-care-numbers.md): whether the same-day promise holds, over the last
// week, month or quarter. First replies counted in Care hours, same-day closes, the backlog now, what chats were
// about, the remedies given, and the replies of each Care person.

import { Field, Select } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { BarChart } from "@maneman/ui/BarChart";
import { Table, TableScroll } from "@maneman/ui/Table";
import { SortHeads } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { useLoad } from "@maneman/ui/useLoad";
import { percent, quantity } from "@maneman/web-kit/figures";
import { useCallback, useState, type ReactElement } from "react";
import { care } from "../content/care.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { careApi, type CareNumbers, type CarePeriod } from "./care-api.ts";
import shared from "./care.module.css";
import { Split } from "@maneman/ui/Layout";
import styles from "./care-numbers.module.css";
import { Stack } from "@maneman/ui/Layout";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Toolbar } from "@maneman/ui/Toolbar";
import { NoValue } from "@maneman/ui/NoValue";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = care.numbers;
const PERIODS: readonly CarePeriod[] = ["7", "30", "90"];

const isPeriod = (value: string): value is CarePeriod => PERIODS.some((period) => period === value);

/** "86%", or NoValue with nothing to count. */
const shareOf = (share: number | null): ReactElement | string => (share === null ? <NoValue /> : percent(share * 100));
const minutes = (value: number | null): ReactElement | string => (value === null ? <NoValue /> : copy.minutes(value));

function Figures({ numbers }: { numbers: CareNumbers }) {
  const overdue = numbers.backlog.overdue;
  return (
    <StatTiles>
      <StatTile label={copy.chats} value={numbers.replies.chats} />
      <StatTile label={copy.firstReply} value={minutes(numbers.replies.median_minutes)} />
      <StatTile label={copy.withinTarget} value={shareOf(numbers.replies.within_target)} />
      <StatTile label={copy.sameDay} value={shareOf(numbers.same_day)} />
      <StatTile label={copy.waitingOnUs} value={numbers.backlog.waiting_on_us} />
      <StatTile label={copy.overdue} value={overdue} tone={overdue > 0 ? STATE_TONES.due.overdue : "plain"} />
      <StatTile label={copy.waitingOnClient} value={numbers.backlog.waiting_on_client} />
    </StatTiles>
  );
}

/** One of the counts by reason, a line each, or a line saying there were none. */
function Counted(props: { titleId: string; title: string; lines: readonly string[]; empty: string }) {
  const { titleId, title, lines } = props;
  return (
    <Panel titleId={titleId} title={title}>
      {lines.length === 0 ? (
        <EmptyState look="panel" line={props.empty} />
      ) : (
        <ul className={shared.reasons}>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** What chats were about, the most asked first, each a bar beside its count. */
function Reasons({ numbers }: { numbers: CareNumbers }) {
  const bars = [...numbers.reasons]
    .sort((one, other) => other.chats - one.chats)
    .map((row) => ({
      key: row.reason,
      label: care.reasons[row.reason as keyof typeof care.reasons],
      value: row.chats,
      shown: quantity(row.chats),
    }));
  return (
    <Panel titleId="care-reasons" title={copy.reasons}>
      {bars.length === 0 ? (
        <EmptyState look="panel" line={copy.noReasons} />
      ) : (
        <BarChart label={copy.reasons} bars={bars} />
      )}
    </Panel>
  );
}

function Remedies({ numbers }: { numbers: CareNumbers }) {
  const remedies = numbers.remedies.map((row) =>
    copy.remedied(care.remedy.reasons[row.reason as keyof typeof care.remedy.reasons], row.remedies, row.visits),
  );
  return <Counted titleId="care-remedies" title={copy.remedies} lines={remedies} empty={copy.noRemedies} />;
}

function ByPerson({ numbers }: { numbers: CareNumbers }) {
  return (
    <Panel titleId="care-people" title={copy.byPerson}>
      {numbers.by_person.length === 0 ? (
        <EmptyState look="panel" line={copy.noPeople} />
      ) : (
        <PeopleTable numbers={numbers} />
      )}
    </Panel>
  );
}

type PersonRow = CareNumbers["by_person"][number];

const PEOPLE_COLUMNS: readonly Column<PersonRow>[] = [
  { label: copy.columns.person, sort: (row) => row.email },
  { label: copy.chats, sort: (row) => row.chats, figure: true, width: "count" },
  { label: copy.firstReply, sort: (row) => row.median_minutes ?? -1, figure: true, width: "count" },
  { label: copy.withinTarget, sort: (row) => row.within_target ?? -1, figure: true, width: "count" },
];

function PeopleTable({ numbers }: { numbers: CareNumbers }) {
  const view = useTableView(numbers.by_person, PEOPLE_COLUMNS);
  return (
    <TableScroll labelledBy="care-numbers">
      <Table className={styles.people}>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((row) => (
            <tr key={row.email}>
              <th scope="row" className={shared.who}>
                <span className={styles.address}>{row.email}</span>
              </th>
              <td className={shared.figure}>{quantity(row.chats)}</td>
              <td className={shared.figure}>{minutes(row.median_minutes)}</td>
              <td className={shared.figure}>{shareOf(row.within_target)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** The days the figures count, beside the page's title. */
function Span({ from, to }: { from: string; to: string }) {
  useHeaderSub(copy.span(from, to));
  return null;
}

function Numbers({ period }: { period: CarePeriod }) {
  const load = useCallback(() => careApi.careNumbers(period), [period]);
  const [loaded, retry] = useLoad(load, `care numbers ${JSON.stringify(period)}`);
  if (loaded.state === "loading") return <PanelLoading shape="figures" />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const numbers = loaded.value;
  return (
    <>
      <Span from={numbers.from} to={numbers.to} />
      <Figures numbers={numbers} />
      {/* What chats were about beside who answered them, the remedies given beneath, as the redesign draws them. */}
      <Split look="even">
        <Reasons numbers={numbers} />
        <ByPerson numbers={numbers} />
      </Split>
      <Remedies numbers={numbers} />
    </>
  );
}

/** Over how long the figures count: the last week, 30 days or 90. */
function PeriodChoice({ period, onPeriod }: { period: CarePeriod; onPeriod: (period: CarePeriod) => void }) {
  return (
    <Field label={copy.period} labelHidden>
      {(control) => (
        <Select
          {...control}
          pill
          width="choice"
          value={period}
          onChange={(event) => {
            if (isPeriod(event.target.value)) onPeriod(event.target.value);
          }}
        >
          {PERIODS.map((each) => (
            <option key={each} value={each}>
              {copy.periods[each]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function CareNumbersScreen() {
  const [period, setPeriod] = useState<CarePeriod>("7");
  return (
    <Stack>
      <Toolbar label={copy.period}>
        <PeriodChoice period={period} onPeriod={setPeriod} />
      </Toolbar>
      <Numbers key={period} period={period} />
    </Stack>
  );
}
