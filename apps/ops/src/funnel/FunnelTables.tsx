// The Funnel page's tables (docs/decisions/0288-attribution-and-conversions.md): each cohort fitted in the period by
// what it paid within 30, 90 and 180 days, to who sees money; why leads were lost, by source and city; and what the
// clients consulted told ops beside the channel the rule gives them.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { classes } from "@maneman/ui/classes";
import { columnWidth, type ColumnWidth, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { roundRupees } from "@maneman/web-kit/money";
import { quantity } from "@maneman/web-kit/figures";
import { channelNamed } from "@rules/policy/channels.ts";
import { HEARD_FROM } from "@rules/policy/heard-from.ts";
import { funnel as copy } from "../content/funnel.ts";
import type { Acquisition, ChannelCode } from "./funnel-api.ts";

/** The cohorts' columns: the channel, the clients fitted, then what they paid by 30, 90 and 180 days. */
const COHORT_WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "count", "amount", "amount", "amount"];

/** Nothing where the read sent no cohorts: to a login that does not see money. */
export function Cohorts({ figures }: { figures: Acquisition }) {
  const { cohort_complete: complete, cohorts } = figures;
  if (cohorts === undefined) return null;
  const shown = (amount: number, whole: boolean) =>
    whole ? roundRupees(amount) : copy.cohorts.soFar(roundRupees(amount));
  return (
    <Panel titleId="funnel-cohorts" title={copy.cohorts.title}>
      {cohorts.length === 0 ? (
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
              {cohorts.map((row) => (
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

/** Why the period's leads were lost, the commonest first, with where they came from and where they are. */
export function LostLeads({ figures }: { figures: Acquisition }) {
  const [why, leads, sources, cities] = copy.lost.columns;
  return (
    <Panel titleId="funnel-lost" title={copy.lost.title}>
      {figures.lost.length === 0 ? (
        <EmptyState look="panel" line={copy.lost.none} />
      ) : (
        <TableScroll labelledBy="funnel-lost">
          <Table>
            <thead>
              <tr>
                <th scope="col" className={columnWidth("amount")}>
                  {why}
                </th>
                <th scope="col" className={classes(FIGURE, columnWidth("count"))}>
                  {leads}
                </th>
                <th scope="col">{sources}</th>
                <th scope="col">{cities}</th>
              </tr>
            </thead>
            <tbody>
              {figures.lost.map((row) => (
                <tr key={row.reason}>
                  <RowHead>{row.reason}</RowHead>
                  <td className={FIGURE}>{quantity(row.leads)}</td>
                  <td>
                    {copy.lost.counts(
                      row.sources.map((each) => ({ name: channelNamed(each.channel), leads: each.leads })),
                    )}
                  </td>
                  <td>
                    {copy.lost.counts(
                      row.cities.map((each) => ({ name: each.city ?? copy.lost.noCity, leads: each.leads })),
                    )}
                  </td>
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
