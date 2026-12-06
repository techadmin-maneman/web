// The client's use of the site and the app, on their page (docs/posthog/DESIGN.md): the PostHog cohorts they are in,
// their ten newest named actions, each with its recording where there is one, and their person in PostHog. Nothing of
// it shows for a client who turned measurement off.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { ReadRow } from "@maneman/ui/RecordRows";
import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { TextLink } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { useCallback } from "react";
import form from "@maneman/ui/forms.module.css";
import { siteUse as copy } from "../content/site-use.ts";
import { clientsApi, type ClientUsage } from "./clients-api.ts";

type Action = NonNullable<ClientUsage["actions"]>[number];

/** "6 Dec, 10:15 am" */
export const whenOf = (at: string) => `${shortDate(indiaDate(at))}, ${indiaClock(at)}`;

function ActionRow({ action }: { action: Action }) {
  return (
    <ReadRow
      label={whenOf(action.at)}
      value={
        <>
          {action.name}
          {action.recording_url !== null && (
            <>
              {" · "}
              <TextLink compact inline newTab href={action.recording_url} aria-label={copy.recordingOf(action.name)}>
                {copy.recording}
              </TextLink>
            </>
          )}
        </>
      }
    />
  );
}

function Rows({ usage }: { usage: ClientUsage }) {
  if (!usage.measured) return <EmptyState look="panel" line={copy.notMeasured} />;
  return (
    <>
      <SettingPairs>
        <ReadRow
          label={copy.cohorts}
          value={usage.cohorts.length === 0 ? copy.none : usage.cohorts.map(({ name }) => name).join(", ")}
        />
        {usage.actions === null && <ReadRow label={copy.latest} value={copy.unread} />}
        {usage.actions?.length === 0 && <ReadRow label={copy.latest} value={copy.noActions} />}
        {usage.actions?.map((action) => (
          <ActionRow key={`${action.at} ${action.name}`} action={action} />
        ))}
      </SettingPairs>
      {usage.person_url !== null && (
        <div className={form.recordFoot}>
          <TextLink compact newTab href={usage.person_url}>
            {copy.posthog}
          </TextLink>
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
      {loaded.state === "loaded" && <Rows usage={loaded.value} />}
    </Panel>
  );
}
