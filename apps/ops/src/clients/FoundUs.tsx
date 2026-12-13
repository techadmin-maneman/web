// How a client found us, on their page (docs/decisions/0288-attribution-and-conversions.md): their channel by the
// rule and their last touch's, their first and last touch, and how many there were; what they told ops when asked at
// the consultation, kept apart and changed where it reads; and whether their details still go to Google and Meta,
// which they may ask to stop.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { Panel } from "@maneman/ui/Panel";
import { ChoiceRow, ReadRow, TextRow } from "@maneman/ui/RecordRows";
import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, listDate, yearInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { isOneOf } from "@rules/lib/one-of.ts";
import { channelNamed, DECLARED_CHANNELS, type DeclaredChannel } from "@rules/policy/channels.ts";
import { HEARD_FROM, heardByChannel, type HeardFrom } from "@rules/policy/heard-from.ts";
import { useCallback } from "react";
import form from "@maneman/ui/forms.module.css";
import { foundUs as copy } from "../content/found-us.ts";
import { useAccess } from "../lib/access.ts";
import { clientsApi, type ClientAttribution } from "./clients-api.ts";

type Touch = NonNullable<ClientAttribution["first_touch"]>;

/** An instant's day in India, as the console lists days. */
const dayOf = (instant: string) => listDate(indiaDate(instant), yearInIndia(apiNow()));

/** A touch in a line: its channel, its campaign or link, and its day. */
const touchWords = (touch: Touch | null) =>
  touch === null
    ? copy.none
    : copy.touch(
        channelNamed(touch.channel),
        touch.link_name === null ? touch.utm_campaign : copy.link(touch.link_name),
        dayOf(touch.at),
      );

const HEARD = HEARD_FROM.map((each) => [each.code, each.label] as const);

/** The channel they gave on the call that brought them; null where none did, or a code settled their channel since. */
function saidOnCall({ first_touch, attributed_channel }: ClientAttribution): DeclaredChannel | null {
  if (first_touch?.via !== "call" || first_touch.channel !== attributed_channel) return null;
  return isOneOf(DECLARED_CHANNELS, attributed_channel) ? attributed_channel : null;
}

/** What they told us: the answer ops kept or, without one, what they said on the call that brought them. */
const toldUs = (found: ClientAttribution): HeardFrom | null => found.heard_from ?? heardByChannel(saidOnCall(found));

/**
 * The answers to pick from. Before one of them is told, the first is what they said on the call where the list has no
 * such answer ("Already knew us"), else what their channel says, or "Not asked yet"; after, there is neither, since an
 * answer is changed, never taken back.
 */
function heardChoices(found: ClientAttribution) {
  if (toldUs(found) !== null) return HEARD;
  const said = saidOnCall(found);
  const byChannel = heardByChannel(found.attributed_channel);
  const answer = HEARD.find(([code]) => code === byChannel)?.[1];
  const untold = answer === undefined ? copy.notAsked : copy.byChannel(answer);
  return [["", said === null ? untold : copy.call.channels[said]] as const, ...HEARD];
}

function Rows(props: { clientId: string; name: string; found: ClientAttribution; onChanged: () => void }) {
  const { found, clientId } = props;
  const access = useAccess();
  const mayTell = access.mayCall("POST /api/clients/{id}/heard-from");
  const save = async (heardFrom: string, other: string | null) => {
    const code = HEARD_FROM.find((each) => each.code === heardFrom)?.code;
    if (code === undefined) return copy.errors.heard_from;
    const answer = await clientsApi.setHeardFrom(clientId, {
      heard_from: code,
      ...(other === null ? {} : { heard_from_other: other }),
    });
    if (!answer.ok) return errorText(copy.errors, answer);
    props.onChanged();
    return null;
  };
  return (
    <>
      <SettingPairs>
        <ReadRow
          label={copy.rows.channel}
          value={found.attributed_channel === null ? copy.none : channelNamed(found.attributed_channel)}
        />
        <ReadRow
          label={copy.rows.lastTouch}
          value={found.last_touch_channel === null ? copy.none : touchWords(found.last_touch)}
        />
        <ReadRow label={copy.rows.firstTouch} value={touchWords(found.first_touch)} />
        <ReadRow label={copy.rows.touches} value={String(found.touches)} />
        <ChoiceRow
          label={copy.rows.heardFrom}
          mayChange={mayTell}
          value={toldUs(found) ?? ""}
          choices={heardChoices(found)}
          save={(chosen) =>
            // What they said on the call, left as it is: told already, and kept.
            chosen === "" && saidOnCall(found) !== null
              ? Promise.resolve(null)
              : save(chosen, chosen === "other" ? found.heard_from_other : null)
          }
        />
        {found.heard_from === "other" && (
          <TextRow
            label={copy.other}
            maxLength={80}
            mayChange={mayTell}
            value={found.heard_from_other ?? ""}
            save={(typed) =>
              typed.trim() === "" ? Promise.resolve(copy.errors.heard_from_other) : save("other", typed.trim())
            }
          />
        )}
        <ReadRow
          label={copy.rows.sharing}
          value={found.sharing_stopped_at === null ? copy.sharing : copy.stopped(dayOf(found.sharing_stopped_at))}
        />
      </SettingPairs>
      {found.sharing_stopped_at === null && access.mayCall("POST /api/clients/{id}/stop-sharing") && (
        <div className={form.recordFoot}>
          <DeleteAction
            icon={ACTION_ICONS.ban}
            name={props.name}
            words={copy.stopping}
            send={() => clientsApi.stopSharing(clientId)}
            refusal={(code) => errorText(copy.errors, { code })}
            onDeleted={props.onChanged}
          />
        </div>
      )}
    </>
  );
}

export function FoundUs(props: { clientId: string; name: string }) {
  const read = useCallback(() => clientsApi.attribution(props.clientId), [props.clientId]);
  const [loaded, retry] = useLoad(read);
  return (
    <Panel titleId="found-us" title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <Rows clientId={props.clientId} name={props.name} found={loaded.value} onChanged={retry} />
      )}
    </Panel>
  );
}
