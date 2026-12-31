// A client's lead, on their page (docs/decisions/0320-lead-stages.md): each stage, read from what happened, with the
// day it was first reached; and whether the lead was lost, why (one of the job sheet's lost reasons, as the
// consultation's reason is) and the client's objection, changed where it reads.

import { DeleteAction } from "@maneman/ui/DeleteAction";
import form from "@maneman/ui/forms.module.css";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { Fact } from "@maneman/ui/DescriptionList";
import { SettingPairs, ValueRow } from "@maneman/ui/ValueRow";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { say } from "@maneman/ui/say";
import { useLoad } from "@maneman/ui/useLoad";
import { SAID } from "@maneman/ui/words";
import { apiNow } from "@maneman/web-kit/clock";
import { fullDate, indiaDate, listDate, yearInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { LOST_OBJECTION_MAX } from "@rules/policy/lost-leads.ts";
import { useCallback, useState } from "react";
import { leadStages as copy } from "../content/lead-stages.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi, type ClientAttribution } from "./clients-api.ts";

/** One of the job sheet's lost reasons, as the client's record lists them. */
interface Reason {
  readonly code: string;
  readonly label: string;
}

/** The day a stage was first reached, as the console lists days, or that it is not reached yet. */
const dayOf = (instant: string | null) =>
  instant === null ? copy.notYet : listDate(indiaDate(instant), yearInIndia(apiNow()));

/** Not lost, then the job sheet's reasons, and the one kept, in its own words, should ops have taken it off since. */
function choicesFor(
  reasons: readonly Reason[],
  kept: string | null,
  keptLabel: string | null,
): readonly (readonly [string, string])[] {
  const listed = reasons.map((reason) => [reason.code, reason.label] as const);
  const gone =
    kept !== null && !reasons.some((reason) => reason.code === kept) ? [[kept, keptLabel ?? kept] as const] : [];
  return [["", copy.notLost] as const, ...listed, ...gone];
}

/**
 * Takes staff's note of a wrong number off, once asked. What it asked about is what it sends, whatever is noted since, and
 * its question stays, with why it was refused, though the panel read again has no such note.
 */
function RightNumber(props: { clientId: string; name: string; noted: string | null; onChanged: () => Promise<void> }) {
  const { clientId, noted, onChanged } = props;
  const [asked, setAsked] = useState<string | null>(null);
  const about = asked ?? noted;
  if (about === null) return null;
  return (
    <div className={form.recordFoot}>
      <DeleteAction
        act="client.wrong-number"
        tone="danger"
        icon={null}
        name={props.name}
        words={copy.rightNumber}
        send={async () => {
          const answer = await clientsApi.takeOffWrongNumber(clientId, about);
          if (!answer.ok) await onChanged();
          return answer;
        }}
        refusal={(code) => errorText(copy.errors, { code })}
        onDeleted={() => {
          say({ words: SAID.saved });
          void onChanged();
        }}
        onAsking={(asking) => {
          setAsked(asking ? noted : null);
        }}
      />
    </div>
  );
}

function Rows(props: {
  clientId: string;
  name: string;
  reasons: readonly Reason[];
  lead: ClientAttribution;
  onChanged: () => Promise<void>;
}) {
  const { lead, clientId } = props;
  // Undefined from an API a release behind.
  const noted = (lead.number_wrong_at as string | null | undefined) ?? null;
  const access = useAccess();
  const mayChange = access.mayCall("POST /api/clients/{id}/lost");
  const save = async (reason: string, objection: string | null) => {
    const answer = await clientsApi.setLost(clientId, {
      lost_reason: reason === "" ? null : reason,
      ...(reason === "" || objection === null ? {} : { lost_objection: objection }),
    });
    if (!answer.ok) return errorText(copy.errors, answer);
    await props.onChanged();
    return null;
  };
  return (
    <>
      <SettingPairs>
        <Fact term={copy.rows.became} details={dayOf(lead.became_lead_at)} />
        <Fact term={copy.rows.firstReply} details={dayOf(lead.first_reply_at)} />
        <Fact term={copy.rows.qualified} details={dayOf(lead.qualified_at)} />
        <Fact term={copy.rows.attended} details={dayOf(lead.attended_at)} />
        <Fact
          term={copy.rows.fitted}
          details={lead.fitted_at === null ? copy.notYet : fullDate(indiaDate(lead.fitted_at))}
        />
        <ValueRow
          kind="choice"
          label={copy.rows.lost}
          mayChange={mayChange}
          value={lead.lost_reason ?? ""}
          choices={choicesFor(props.reasons, lead.lost_reason, lead.lost_reason_label)}
          save={(chosen) => save(chosen, lead.lost_objection)}
          // Lost takes the follow-up away, and "Not lost" the day to try again: neither comes back.
          undo={false}
          rereads
        />
        {lead.lost_reason !== null && (
          <>
            <Fact term={copy.rows.lostOn} details={dayOf(lead.lost_at)} />
            <ValueRow
              kind="words"
              label={copy.rows.objection}
              maxLength={LOST_OBJECTION_MAX}
              mayChange={mayChange}
              value={lead.lost_objection ?? ""}
              shown={lead.lost_objection ?? <NoValue />}
              save={(typed) => save(lead.lost_reason ?? "", typed.trim() === "" ? null : typed.trim())}
              rereads
            />
          </>
        )}
        {noted !== null && <Fact term={copy.rows.wrongNumber} details={dayOf(noted)} />}
      </SettingPairs>
      {access.mayCall("POST /api/clients/{id}/number-wrong/take-off") && (
        <RightNumber clientId={clientId} name={props.name} noted={noted} onChanged={props.onChanged} />
      )}
    </>
  );
}

export function LeadStages(props: { clientId: string; name: string; reasons: readonly Reason[] }) {
  const read = useCallback(() => clientsApi.attribution(props.clientId), [props.clientId]);
  const [loaded, retry, , reread] = useLoad(read);
  return (
    <Panel titleId="lead-stages" title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Rows {...props} lead={loaded.value} onChanged={reread} />}
    </Panel>
  );
}
