// The Funnel page's steps from lead to fitted (docs/decisions/0324-the-weekly-dashboard.md): for each channel and the
// total, the clients fitted, the close rate over consultations done, the no-show rate, the middle first reply, the
// period's new clients fitted since and what each cost, the tiers fitted and why leads were lost.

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
  SUM,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { lengthShort } from "@maneman/web-kit/visit-length";
import { quantity } from "@maneman/web-kit/figures";
import { areaWhole, dotsKept } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";
import { channelNamed } from "@rules/policy/channels.ts";
import { funnel } from "../content/funnel.ts";
import type { Acquisition } from "./funnel-api.ts";

const copy = funnel.toFitted;

/** As the table narrows: what each new client fitted cost goes beneath how many, then the no-shows beneath the close
 * rate. */
const COST = "early";
const NO_SHOWS = "second";

/** The columns by what each holds: the channel, counts and rates, the first reply and what each fit cost. The tiers and
 * why the rest were lost are words, of as many lines as they need. */
const COLUMNS: readonly { readonly width?: ColumnWidth; readonly givesWay?: GivesWay }[] = [
  {},
  { width: "count" },
  { width: "count" },
  { width: "count", givesWay: NO_SHOWS },
  { width: "short" },
  { width: "count" },
  { width: "amount", givesWay: COST },
];

type Row = Acquisition["totals"];

/** A tier's code as words: "premium" is Premium. */
export const tierWords = (tier: string): string => {
  const words = tier.replaceAll("_", " ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/** The no-shows over the consultations done or missed. */
export const noShowShare = (row: Row): string => copy.share(row.steps.no_shows, row.consults_done + row.steps.no_shows);

/** A cell's words, each name kept with its count, or the console's mark for a value there is none of, as every table
 * writes a gap. */
const orNone = (line: string) => (line === "" ? <NoValue /> : dotsKept(areaWhole(line)));

function StepCells({ row }: { row: Row }) {
  const { steps } = row;
  const missed = noShowShare(row);
  const cost = steps.leads_fitted === 0 ? null : roundRupees(row.spend / steps.leads_fitted);
  return (
    <>
      <td className={FIGURE}>{quantity(steps.fitted)}</td>
      <td className={FIGURE}>
        {orNone(copy.share(steps.fitted, row.consults_done))}
        <CellDetail once={NO_SHOWS}>{missed === "" ? <NoValue /> : copy.missed(missed)}</CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(NO_SHOWS))}>{orNone(missed)}</td>
      <td className={FIGURE}>
        {steps.first_reply_minutes === null ? <NoValue /> : lengthShort(steps.first_reply_minutes)}
      </td>
      <td className={FIGURE}>
        {quantity(steps.leads_fitted)}
        <CellDetail once={COST}>{cost === null ? <NoValue /> : funnel.channels.each(cost)}</CellDetail>
      </td>
      <td className={classes(FIGURE, givesWay(COST))}>{cost ?? <NoValue />}</td>
      <td className={SUM}>
        {orNone(copy.counts(steps.tiers.map((each) => ({ name: tierWords(each.tier), clients: each.clients }))))}
      </td>
      <td className={SUM}>
        {orNone(copy.counts(steps.lost.map((each) => ({ name: each.reason, clients: each.clients }))))}
      </td>
    </>
  );
}

export function ToFitted({ figures }: { figures: Acquisition }) {
  return (
    <Panel titleId="funnel-to-fitted" title={copy.title}>
      {figures.rows.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <TableScroll labelledBy="funnel-to-fitted">
          <Table>
            <thead>
              <tr>
                {copy.columns.map((head, index) => (
                  <th
                    key={head}
                    scope="col"
                    className={classes(
                      index === 0 || index > 6 ? undefined : FIGURE,
                      columnWidth(COLUMNS[index]?.width),
                      givesWay(COLUMNS[index]?.givesWay),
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
                  <StepCells row={row} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <RowHead>{funnel.channels.total}</RowHead>
                <StepCells row={figures.totals} />
              </tr>
            </tfoot>
          </Table>
        </TableScroll>
      )}
    </Panel>
  );
}
