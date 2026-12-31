// The client beside their chat (docs/decisions/0140-the-client-panel.md): since when someone is a lead, and what made
// them one; their next and last visit, free service visits, city and who answers them; a link to each part of their page where
// Care book, move or take payment; and their use of the site and the app (ADR 0366).

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { useLoad } from "@maneman/ui/useLoad";
import { clockOf, fullDate, indiaDate } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useCallback, useId } from "react";
import { api, isErased, type ClientVisit } from "../api.ts";
import { clientsApi, cohortLines, PostHogLink, RecordingLink, whenOf } from "../clients/index.ts";
import { siteUse } from "../content/site-use.ts";
import { OpsButtonLink } from "../frame/Shell.tsx";
import { care } from "../content/care.ts";
import { dispatch } from "../content/dispatch.ts";
import { clientPath, type ClientTab } from "../route.ts";
import { strong, typeLook } from "@maneman/ui/type";
import styles from "./care.module.css";

const copy = care.panel;

/** "Thu 24 Sep, 12:00 pm · Service visit" */
function visitLine(visit: ClientVisit): string {
  const kind = visit.service ?? (visit.type === null ? "" : dispatch.typeNames[visit.type]);
  return copy.visit(`${plainDay(visit.date)}, ${clockOf(visit.starts_at)}`, kind);
}

const LINKS: readonly (readonly [ClientTab, string, string])[] = [
  ["visits", copy.links.visits, ACTION_ICONS.calendar],
  ["payments", copy.links.payments, ACTION_ICONS.receipt],
  ["pieces", copy.links.pieces, ACTION_ICONS.package],
  ["consents", copy.links.consents, ACTION_ICONS.fileCheck],
];

/** A button to each part of the client's page, one beneath another. */
export function ClientLinks({ personId }: { readonly personId: string }) {
  return LINKS.map(([tab, label, icon]) => (
    <OpsButtonLink key={tab} variant="secondary" size="small" icon={icon} to={clientPath(personId, tab)}>
      {label}
    </OpsButtonLink>
  ));
}

/** `answers`, who answers them: their Care person, or a lead's owner in Growth, by what they are called. */
export function ClientPanel(props: { readonly personId: string; readonly answers: readonly [string, string] }) {
  const { personId, answers } = props;
  const load = useCallback(() => api.client(personId), [personId]);
  const [loaded] = useLoad(load);
  const record = loaded.state === "loaded" && !isErased(loaded.value) ? loaded.value : null;
  const [next] = record?.visits.upcoming ?? [];
  const [last] = record?.visits.past ?? [];
  // Who answers them is the chat's own, so it stands while the client's record is read, or where it cannot be.
  return (
    <DescriptionList size="small" aria-label={copy.title}>
      {record !== null && (
        <>
          {record.lead !== null && (
            <>
              <Fact term={copy.leadSince} details={fullDate(indiaDate(record.lead.since))} />
              <Fact term={copy.source} details={copy.sources[record.lead.source]} />
            </>
          )}
          <Fact term={copy.next} details={next === undefined ? copy.none : visitLine(next)} />
          <Fact term={copy.last} details={last === undefined ? copy.none : visitLine(last)} />
          <Fact term={copy.credits} details={record.credits === null ? copy.none : record.credits.visits} />
          <Fact term={copy.city} details={record.city.name ?? record.address?.city ?? copy.noCity} />
        </>
      )}
      <Fact term={answers[0]} details={answers[1]} />
    </DescriptionList>
  );
}

/**
 * Their cohorts and newest named action under the client page's own title for them, with its recording and their
 * person in PostHog, where their use is measured.
 */
export function ClientUse({ personId }: { readonly personId: string }) {
  const read = useCallback(() => clientsApi.usage(personId), [personId]);
  const [use] = useLoad(read);
  const titleId = useId();
  if (use.state !== "loaded" || !use.value.measured) return null;
  const usage = use.value;
  const [latest] = usage.actions ?? [];
  const action = latest === undefined ? siteUse.none : siteUse.action(latest.name, whenOf(latest.at));
  const recorded = latest !== undefined && latest.recording_url !== null;
  return (
    <>
      <div className={styles.use}>
        <h4 id={titleId} className={typeLook("body", strong)}>
          {siteUse.title}
        </h4>
        <DescriptionList size="small" aria-labelledby={titleId}>
          <Fact term={siteUse.cohorts} details={cohortLines(usage)} />
          <Fact term={siteUse.latest} details={usage.actions === null ? siteUse.unread : action} />
        </DescriptionList>
      </div>
      {(recorded || usage.person_url !== null) && (
        <div className={styles.panelLinks}>
          {latest !== undefined && <RecordingLink action={latest} />}
          {usage.person_url !== null && (
            <PostHogLink href={usage.person_url} icon={VERBS.newTab}>
              {siteUse.posthog}
            </PostHogLink>
          )}
        </div>
      )}
    </>
  );
}
