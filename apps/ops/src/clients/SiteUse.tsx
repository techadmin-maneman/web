// The client's use of the site and the app, on their page (ADR 0366): the PostHog cohorts they are in, their ten
// newest named actions, each with its recording where there is one, and their person in PostHog. Nothing of it shows
// for a client who turned measurement off.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ButtonLink } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { ReadLines, ReadRow } from "@maneman/ui/RecordRows";
import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { Failed, PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { states } from "@maneman/ui/words";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, listDate, yearInIndia } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useCallback, type ReactNode } from "react";
import form from "@maneman/ui/forms.module.css";
import { siteUse as copy } from "../content/site-use.ts";
import { clientsApi, type ClientUsage } from "./clients-api.ts";

type Action = NonNullable<ClientUsage["actions"]>[number];

/** "6 Dec, 10:15 am"; in another year, "6 Dec 2025, 10:15 am". */
export const whenOf = (at: string) => keptWhole(`${listDate(indiaDate(at), yearInIndia(apiNow()))}, ${indiaClock(at)}`);

/** Their cohorts' names, one to a line. */
export function cohortLines(usage: ClientUsage): ReactNode {
  if (usage.cohorts.length === 0) return copy.none;
  return <ReadLines>{usage.cohorts.map(({ name }) => name).join("\n")}</ReadLines>;
}

/** A page of theirs in PostHog, opened in a new tab: their person, or a recording. */
export function PostHogLink(props: { readonly href: string; readonly icon: string; readonly children: ReactNode }) {
  return (
    <ButtonLink
      variant="secondary"
      size="small"
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
      icon={props.icon}
    >
      {props.children}
    </ButtonLink>
  );
}

/** An action's recording, told from the others by the action and its time. */
export function RecordingLink({ action }: { readonly action: Action }) {
  if (action.recording_url === null) return null;
  return (
    <PostHogLink href={action.recording_url} icon={ACTION_ICONS.eye}>
      {copy.recording}
      <VisuallyHidden>{copy.recordingOf(action.name, whenOf(action.at))}</VisuallyHidden>
    </PostHogLink>
  );
}

function Rows({ usage, onRetry }: { usage: ClientUsage; onRetry: () => void }) {
  if (!usage.measured) return <EmptyState look="panel" icon={ACTION_ICONS.eyeOff} line={copy.notMeasured} />;
  return (
    <>
      <SettingPairs>
        <ReadRow label={copy.cohorts} value={cohortLines(usage)} />
        {usage.actions?.length === 0 && <ReadRow label={copy.latest} value={copy.none} />}
        {usage.actions?.map((action) => (
          <ReadRow
            key={`${action.at} ${action.name}`}
            label={action.name}
            value={whenOf(action.at)}
            action={action.recording_url === null ? undefined : <RecordingLink action={action} />}
          />
        ))}
      </SettingPairs>
      {usage.actions === null && <Failed message={copy.unread} retry={states.retry} onRetry={onRetry} />}
      {usage.person_url !== null && (
        <div className={form.recordFoot}>
          <PostHogLink href={usage.person_url} icon={ACTION_ICONS.externalLink}>
            {copy.posthog}
          </PostHogLink>
        </div>
      )}
    </>
  );
}

export function SiteUse({ clientId }: { clientId: string }) {
  const read = useCallback(() => clientsApi.usage(clientId), [clientId]);
  const [loaded, retry] = useLoad(read);
  return (
    <Panel titleId="site-use" title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Rows usage={loaded.value} onRetry={retry} />}
    </Panel>
  );
}
