// How a client found us, on their page (docs/decisions/0288-attribution-and-conversions.md): their channel, their first
// and last touch, and how many there were; the campaign link ops tagged them to, over their first (./TagToLink.tsx); what
// they told ops when asked, kept apart; and whether their details still go to Google and Meta, which they may stop.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { Panel } from "@maneman/ui/Panel";
import { Fact } from "@maneman/ui/DescriptionList";
import { SettingPairs, ValueRow } from "@maneman/ui/ValueRow";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail } from "@maneman/ui/Table";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { isOneOf } from "@rules/lib/one-of.ts";
import { channelNamed, DECLARED_CHANNELS, type DeclaredChannel } from "@rules/policy/channels.ts";
import { HEARD_FROM, heardByChannel, type HeardFrom } from "@rules/policy/heard-from.ts";
import { useCallback, useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { foundUs as copy } from "../content/found-us.ts";
import { dayOf } from "../cohorts/index.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { useTakeOff } from "../lib/take-off.tsx";
import { clientsApi, type ClientAttribution } from "./clients-api.ts";
import { TagToLink } from "./TagToLink.tsx";

type Touch = NonNullable<ClientAttribution["first_touch"]>;

/** A touch in a line: its channel, its campaign or link, and its day. */
const touchWords = (touch: Touch) =>
  copy.touch(
    channelNamed(touch.channel),
    touch.link_name === null ? touch.utm_campaign : copy.link(touch.link_name),
    dayOf(touch.at),
  );

/** Their first touch: the link they are tagged to, over who tagged them and what was recorded; else as recorded. */
function FirstTouch({ found }: { found: ClientAttribution }) {
  const { tag, first_touch: recorded } = found;
  if (tag === null) return recorded === null ? copy.none : touchWords(recorded);
  return (
    <span>
      {copy.touch(channelNamed(tag.channel), copy.link(tag.link_name), dayOf(tag.reached_at))}
      <CellDetail>{copy.tagging.by(tag.by, dayOf(tag.at))}</CellDetail>
      {recorded !== null && <CellDetail>{copy.tagging.was(touchWords(recorded))}</CellDetail>}
    </span>
  );
}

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

/** The same with, for who may tag them, the way to. */
const FirstTouchRow = (props: { found: ClientAttribution; mayTag: boolean; onTag: () => void }) => (
  <Fact
    term={copy.rows.firstTouch}
    details={<FirstTouch found={props.found} />}
    action={
      props.mayTag ? (
        <Button icon={VERBS.change} variant="secondary" size="small" aria-haspopup="dialog" onClick={props.onTag}>
          {props.found.tag === null ? copy.tagging.open : copy.tagging.again}
        </Button>
      ) : undefined
    }
  />
);

function Rows(props: {
  clientId: string;
  name: string;
  found: ClientAttribution;
  onChanged: () => Promise<void>;
  onTag: () => void;
}) {
  const { found, clientId } = props;
  const channel = found.tag?.channel ?? found.attributed_channel;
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
    await props.onChanged();
    return null;
  };
  return (
    <>
      <SettingPairs>
        <Fact term={copy.rows.channel} details={channel === null ? copy.none : channelNamed(channel)} />
        <Fact
          term={copy.rows.lastTouch}
          details={found.last_touch === null ? copy.none : touchWords(found.last_touch)}
        />
        <FirstTouchRow found={found} mayTag={access.mayCall("POST /api/clients/{id}/link-tag")} onTag={props.onTag} />
        <Fact term={copy.rows.touches} details={String(found.touches)} />
        <ValueRow
          kind="choice"
          label={copy.rows.heardFrom}
          mayChange={mayTell}
          value={toldUs(found) ?? ""}
          choices={heardChoices(found)}
          save={(chosen) => save(chosen, chosen === "other" ? found.heard_from_other : null)}
          // An answer is changed, never taken back.
          undo={found.heard_from === null ? false : undefined}
          rereads
        />
        {found.heard_from === "other" && (
          <ValueRow
            kind="words"
            label={copy.other}
            maxLength={80}
            mayChange={mayTell}
            value={found.heard_from_other ?? ""}
            undo={found.heard_from_other === null ? false : undefined}
            rereads
            save={(typed) =>
              typed.trim() === "" ? Promise.resolve(copy.errors.heard_from_other) : save("other", typed.trim())
            }
          />
        )}
        <Fact
          term={copy.rows.sharing}
          details={found.sharing_stopped_at === null ? copy.sharing : copy.stopped(dayOf(found.sharing_stopped_at))}
        />
      </SettingPairs>
      {found.sharing_stopped_at === null && access.mayCall("POST /api/clients/{id}/stop-sharing") && (
        <div className={form.recordFoot}>
          <DeleteAction
            act="client.stop-sharing"
            icon={VERBS.stop}
            name={props.name}
            words={copy.stopping}
            send={() => clientsApi.stopSharing(clientId)}
            refusal={(code) => errorText(copy.errors, { code })}
            onDeleted={() => {
              say({ words: SAID.saved });
              void props.onChanged();
            }}
          />
        </div>
      )}
    </>
  );
}

export function FoundUs(props: { clientId: string; name: string }) {
  const read = useCallback(() => clientsApi.attribution(props.clientId), [props.clientId]);
  const [loaded, retry, shows, reread] = useLoad(read);
  const [tagging, setTagging] = useState(false);
  const [said, tell] = useSaid();
  // Held here, so that why a tag stayed is still said once its drawer has gone.
  const { busy: removing, take, refusal } = useTakeOff(copy.errors);
  const isTagged = (found: ClientAttribution) => found.tag !== null;
  const untag = () => {
    take({
      name: props.name,
      send: () => clientsApi.untag(props.clientId),
      took: ({ undo }) => undo,
      putBack: (undo) => clientsApi.putTagBack(props.clientId, undo),
      ...{ read, isOn: isTagged },
      shows: (found) => {
        if (!isTagged(found)) setTagging(false);
        shows(found);
      },
    });
  };
  return (
    <Panel titleId="found-us" title={copy.title}>
      {refusal}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <Rows
          clientId={props.clientId}
          name={props.name}
          found={loaded.value}
          onChanged={reread}
          onTag={() => {
            tell(null);
            setTagging(true);
          }}
        />
      )}
      {loaded.state === "loaded" && tagging && (
        <TagToLink
          clientId={props.clientId}
          name={props.name}
          tag={loaded.value.tag}
          removing={removing}
          onRemove={untag}
          onClose={() => {
            setTagging(false);
          }}
          onDone={(words) => {
            setTagging(false);
            tell(words);
            // Keeping what is shown, so the keyboard goes back to the button the drawer opened from.
            void reread();
          }}
        />
      )}
    </Panel>
  );
}
