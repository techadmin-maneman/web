// Money › Charges, its rulings of today, or of the days chosen: each case charged or waived, the latest first, a row
// each as the redesign draws them, so a case ops have just charged or waived can still be seen.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { columnWidth, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { ANY_DAY, someDays, useTableView } from "@maneman/ui/useTableView";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { type DecidedNoShow } from "../api.ts";
import { firstShown, noShows } from "../content.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useDaysAsked } from "../lib/days-asked.ts";
import { textLinkLook } from "@maneman/ui/TextLink";
import { clientPath } from "../route.ts";
import styles from "./no-shows.module.css";
import { paymentsApi } from "./payments-api.ts";

const copy = noShows.queue;

/** What a ruling did: a charge, with what it kept, or a waiver. */
function rulingOf(each: DecidedNoShow): string {
  const decided = noShows.decided;
  if (each.decision === "waived") return decided.waived;
  if (each.charge === null) return decided.chargedUnrecorded;
  if (each.charge.kept > 0) return decided.charged(rupees(each.charge.kept));
  return each.charge.credit_spent ? decided.chargedCredit : decided.chargedNothing;
}

const decided = noShows.decided;

/** The rulings, a row each; `dated` writes the day of each beside its time, where they are not all today's. */
function DecidedRows({ cases, dated }: { cases: readonly DecidedNoShow[]; dated: boolean }) {
  const [client, visit, ruling, at] = decided.columns;
  return (
    <TableScroll labelledBy="decided">
      <Table>
        <thead>
          <tr>
            <th scope="col">{client}</th>
            <th scope="col" className={columnWidth("amount")}>
              {visit}
            </th>
            <th scope="col" className={columnWidth("state")}>
              {ruling}
            </th>
            <th scope="col" className={columnWidth(dated ? "state" : "short")}>
              {at}
            </th>
          </tr>
        </thead>
        <tbody>
          {cases.map((each) => (
            <tr key={each.id}>
              <RowHead>
                {each.person === null ? (
                  copy.erased
                ) : (
                  <OpsLink className={textLinkLook({ compact: true })} to={clientPath(each.person.id, "visits")}>
                    {each.person.name}
                  </OpsLink>
                )}
              </RowHead>
              <td>{each.visit_date === null ? copy.undated : shortDate(each.visit_date)}</td>
              <td>{rulingOf(each)}</td>
              <td>
                {dated
                  ? copy.dated(shortDate(indiaDate(each.decided_at)), indiaClock(each.decided_at))
                  : indiaClock(each.decided_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** The cases ruled on today, or on the days chosen, the latest first. */
export function Decided() {
  const [period, setPeriod] = useState(ANY_DAY);
  const [loaded, retry] = useDaysAsked(period, paymentsApi.decidedNoShows);
  const asked = someDays(period);
  const read = loaded.state === "loaded" ? loaded.value : null;
  const view = useTableView(
    read?.cases ?? [],
    [{ label: decided.columns[3], day: (each) => indiaDate(each.decided_at) }],
    { period: { chosen: period, choose: setPeriod } },
  );
  return (
    <Panel titleId="decided" title={asked ? decided.ofPeriod : decided.title}>
      <Narrowing view={view} label={decided.narrow} />
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {read !== null && (asked || view.total > 0) && <DecidedRows cases={view.shown} dated={asked} />}
      {read !== null && <TableEnd view={view} empty={decided.empty} />}
      {read?.more === true && (
        <InlineMessage tone="note" className={styles.first}>
          {firstShown(read.cases.length)}
        </InlineMessage>
      )}
    </Panel>
  );
}
