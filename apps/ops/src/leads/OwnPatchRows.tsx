// The open leads who wear another brand's hair patch, as a table of their own: whose it is, and when another place last
// serviced it and its next service falls due, in the place of where they came from.

import { NoValue } from "@maneman/ui/NoValue";
import { CellDetail, givesWay, rowRule } from "@maneman/ui/Table";
import { plainDay } from "@maneman/web-kit/plain-date";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { leads as copy } from "../content/leads.ts";
import { ownPatchList as words } from "../content/own-patch-list.ts";
import { useAccess } from "../lib/access.ts";
import { brandWords, dayGone, kindWords } from "../lib/own-patch-words.ts";
import { staffName } from "../lib/who.ts";
import {
  CITY_AND_OWNER,
  isServiceOverdue,
  LAST,
  Last,
  LeadTable,
  Lines,
  LogCell,
  Next,
  SOURCE_AND_PATCH,
  Step,
  Who,
} from "./LeadRows.tsx";
import type { Lead } from "./leads-api.ts";
import styles from "./leads.module.css";

function LastService({ lead, today }: { lead: Lead; today: string }) {
  const last = lead.patch?.last_service_on ?? null;
  return last === null ? <NoValue /> : dayGone(last, today);
}

/** When its next service is due, in red once that has passed. */
function NextDue({ lead, today }: { lead: Lead; today: string }) {
  const due = lead.patch?.next_service_on ?? null;
  if (due === null) return <NoValue />;
  return <span className={isServiceOverdue(lead, today) ? styles.late : undefined}>{keptWhole(plainDay(due))}</span>;
}

/** The three columns' values beneath the step, once the table has no room for them. */
function Beneath({ lead, today }: { lead: Lead; today: string }) {
  const { patch } = lead;
  if (patch === null) return null;
  return (
    <>
      <CellDetail once={SOURCE_AND_PATCH}>{dotted(brandWords(patch), kindWords(patch))}</CellDetail>
      <CellDetail once={SOURCE_AND_PATCH} name={words.lastService}>
        <LastService lead={lead} today={today} />
      </CellDetail>
      <CellDetail once={SOURCE_AND_PATCH} name={words.nextDue}>
        <NextDue lead={lead} today={today} />
      </CellDetail>
    </>
  );
}

export function OwnPatchRows(props: { readonly leads: readonly Lead[]; readonly onLog: (lead: Lead) => void }) {
  const today = todayInIndia(apiNow());
  const mayLog = useAccess().mayCall("POST /api/leads/{id}/contacts");
  return (
    <LeadTable
      acts={mayLog}
      columns={[
        [copy.columns.lead],
        [copy.columns.city, CITY_AND_OWNER],
        [words.patch, SOURCE_AND_PATCH],
        [words.lastService, SOURCE_AND_PATCH],
        [words.nextDue, SOURCE_AND_PATCH],
        [copy.columns.step],
        [copy.columns.last, LAST],
        [copy.columns.next],
        [copy.columns.owner, CITY_AND_OWNER],
      ]}
    >
      {props.leads.map((lead) => (
        <tr
          key={lead.id}
          className={rowRule(lead.next?.late === true || isServiceOverdue(lead, today) ? "error" : undefined)}
        >
          <Who lead={lead} />
          <td className={givesWay(CITY_AND_OWNER)}>{lead.city ?? <NoValue />}</td>
          <td className={givesWay(SOURCE_AND_PATCH)}>
            {lead.patch === null ? (
              <NoValue />
            ) : (
              <Lines over={brandWords(lead.patch)} beneath={kindWords(lead.patch)} />
            )}
          </td>
          <td className={givesWay(SOURCE_AND_PATCH)}>
            <LastService lead={lead} today={today} />
          </td>
          <td className={givesWay(SOURCE_AND_PATCH)}>
            <NextDue lead={lead} today={today} />
          </td>
          <td>
            <Step lead={lead} today={today}>
              <Beneath lead={lead} today={today} />
            </Step>
          </td>
          <td className={givesWay(LAST)}>
            <Last last={lead.last} today={today} />
          </td>
          <td className={styles.whole}>
            <Next lead={lead} today={today} />
          </td>
          <td className={givesWay(CITY_AND_OWNER)}>{lead.owner === null ? <NoValue /> : staffName(lead.owner)}</td>
          {mayLog && <LogCell lead={lead} onLog={props.onLog} />}
        </tr>
      ))}
    </LeadTable>
  );
}
