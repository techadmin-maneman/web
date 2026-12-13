// The Funnel page's tables (docs/decisions/0288-attribution-and-conversions.md): each channel's spend and what it
// brought, with what each step cost, the first fits' revenue and every payment's, and the first fits' return on spend;
// each cohort fitted in the period by what it paid within 30, 90 and 180 days; and what the clients consulted told ops
// beside the channel the rule gives them.

import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { classes } from "@maneman/ui/classes";
import {
  CellDetail,
  columnWidth,
  type ColumnWidth,
  FIGURE,
  givesWay,
  type GivesWay,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { quantity } from "@maneman/web-kit/figures";
import { roundRupees, rupees } from "@maneman/web-kit/money";
import { channelNamed } from "@rules/policy/channels.ts";
import { HEARD_FROM } from "@rules/policy/heard-from.ts";
import type { ReactNode } from "react";
import { funnel as copy } from "../content/funnel.ts";
import type { Acquisition, ChannelCode } from "./funnel-api.ts";
import styles from "./funnel.module.css";

type Figures = Acquisition["totals"];

/** As the channels' table narrows: what each cost goes beneath its count, then every payment's revenue beneath the first
 * fits' and the return beneath the spend, then the consultations booked beneath those done. */
const COST = "early";
const ALL_REVENUE = "first";
const RETURN = "first";
const BOOKED = "second";

/** The channels' columns by what each holds, the channel's own given no width, and which give way. */
const CHANNEL_COLUMNS: readonly { readonly width?: ColumnWidth; readonly givesWay?: GivesWay }[] = [
  {},
  { width: "short" },
  { width: "count" },
  { width: "short", givesWay: COST },
  { width: "count", givesWay: BOOKED },
  { width: "count" },
  { width: "short", givesWay: COST },
  { width: "count" },
  { width: "short", givesWay: COST },
  { width: "short" },
  { width: "short", givesWay: ALL_REVENUE },
  { width: "count", givesWay: RETURN },
];

/** The cohorts' columns: the channel, the clients fitted, then what they paid by 30, 90 and 180 days. */
const COHORT_WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "count", "amount", "amount", "amount"];

/** How many there were, and what each cost to the rupee, as a worked-out figure is: the spend over the count. */
function CountAndCost({ spend, count, children }: { spend: number; count: number; children?: ReactNode }) {
  const cost = count === 0 ? null : roundRupees(spend / count);
  return (
    <>
      <td className={FIGURE}>
        {quantity(count)}
        {children}
        <CellDetail once={COST}>{cost === null ? <NoValue /> : copy.channels.each(cost)}</CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(COST))}>{cost ?? <NoValue />}</td>
    </>
  );
}

function FigureCells({ row }: { row: Figures }) {
  const back = row.spend === 0 ? null : copy.roas(row.first_fit_revenue, row.spend);
  return (
    <>
      <td className={FIGURE}>
        {rupees(row.spend)}
        <CellDetail once={RETURN}>{back === null ? <NoValue /> : copy.channels.back(back)}</CellDetail>
      </td>
      <CountAndCost spend={row.spend} count={row.leads} />
      <td className={classes(FIGURE, givesWay(BOOKED))}>{quantity(row.consults_booked)}</td>
      <CountAndCost spend={row.spend} count={row.consults_done}>
        <CellDetail once={BOOKED}>{copy.channels.ofBooked(quantity(row.consults_booked))}</CellDetail>
      </CountAndCost>
      <CountAndCost spend={row.spend} count={row.first_fits} />
      <td className={FIGURE}>
        {rupees(row.first_fit_revenue)}
        <CellDetail once={ALL_REVENUE}>{copy.channels.inAll(rupees(row.revenue))}</CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(ALL_REVENUE))}>{rupees(row.revenue)}</td>
      <td className={classes(FIGURE, givesWay(RETURN))}>{back ?? <NoValue />}</td>
    </>
  );
}

export function ChannelFigures({ figures }: { figures: Acquisition }) {
  return (
    <Panel titleId="funnel-channels" title={copy.channels.title}>
      {figures.rows.length === 0 ? (
        <EmptyState look="panel" line={copy.channels.none} />
      ) : (
        <TableScroll labelledBy="funnel-channels">
          <Table className={styles.channels}>
            <thead>
              <tr>
                {copy.channels.columns.map((head, index) => (
                  <th
                    key={head}
                    scope="col"
                    className={classes(
                      index === 0 ? undefined : FIGURE,
                      columnWidth(CHANNEL_COLUMNS[index]?.width),
                      givesWay(CHANNEL_COLUMNS[index]?.givesWay),
                    )}
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {figures.rows.map((row) => (
                <tr key={row.channel}>
                  <RowHead>{channelNamed(row.channel)}</RowHead>
                  <FigureCells row={row} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <RowHead>{copy.channels.total}</RowHead>
                <FigureCells row={figures.totals} />
              </tr>
            </tfoot>
          </Table>
        </TableScroll>
      )}
    </Panel>
  );
}

export function Cohorts({ figures }: { figures: Acquisition }) {
  const { cohort_complete: complete } = figures;
  const shown = (amount: number, whole: boolean) => (whole ? rupees(amount) : copy.cohorts.soFar(rupees(amount)));
  return (
    <Panel titleId="funnel-cohorts" title={copy.cohorts.title}>
      {figures.cohorts.length === 0 ? (
        <EmptyState look="panel" line={copy.cohorts.none} />
      ) : (
        <TableScroll labelledBy="funnel-cohorts">
          <Table>
            <thead>
              <tr>
                {copy.cohorts.columns.map((head, index) => (
                  <th
                    key={head}
                    scope="col"
                    className={classes(index === 0 ? undefined : FIGURE, columnWidth(COHORT_WIDTHS[index]))}
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {figures.cohorts.map((row) => (
                <tr key={row.channel}>
                  <RowHead>{channelNamed(row.channel)}</RowHead>
                  <td className={FIGURE}>{quantity(row.clients)}</td>
                  <td className={FIGURE}>{shown(row.d30, complete.d30)}</td>
                  <td className={FIGURE}>{shown(row.d90, complete.d90)}</td>
                  <td className={FIGURE}>{shown(row.d180, complete.d180)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
    </Panel>
  );
}

const heardWords = (code: string) => HEARD_FROM.find((each) => each.code === code)?.label ?? copy.heard.notAsked;

export function Heard({ figures }: { figures: Acquisition }) {
  const channels = [...new Set(figures.heard.map((row) => row.channel))];
  const answers = [...new Set(figures.heard.map((row) => row.heard_from))];
  const count = (answer: string, channel: ChannelCode) =>
    figures.heard.find((row) => row.heard_from === answer && row.channel === channel)?.clients ?? 0;
  return (
    <Panel titleId="funnel-heard" title={copy.heard.title}>
      {figures.heard.length === 0 ? (
        <EmptyState look="panel" line={copy.heard.none} />
      ) : (
        <TableScroll labelledBy="funnel-heard">
          <Table>
            <thead>
              <tr>
                <th scope="col">{copy.heard.told}</th>
                {channels.map((channel) => (
                  <th key={channel} scope="col" className={classes(FIGURE, columnWidth("count"))}>
                    {channelNamed(channel)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {answers.map((answer) => (
                <tr key={answer}>
                  <RowHead>{heardWords(answer)}</RowHead>
                  {channels.map((channel) => (
                    <td key={channel} className={FIGURE}>
                      {quantity(count(answer, channel))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
    </Panel>
  );
}
