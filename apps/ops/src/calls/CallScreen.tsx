// One AI call, to review (docs/decisions/0465-calls-reviewed.md): what was said, what it found out and its score side
// by side, each line changed in its own drawer; then agreed with, and on to the next that waits. A phone has the score
// first and what was said folded beneath it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { BarPlace } from "@maneman/ui/bar-place";
import { Button } from "@maneman/ui/Button";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Disclosure } from "@maneman/ui/Disclosure";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { go } from "@maneman/ui/router";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { typeLook } from "@maneman/ui/type";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { firstNameOf } from "@rules/lib/names.ts";
import { hasName } from "@rules/lib/person-name.ts";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { calls } from "../content/calls.ts";
import { PageActions, useRecordHead, useRecordTitle, type RecordHead } from "../frame/PageHead.tsx";
import { CallTurns } from "../lib/CallTurns.tsx";
import { useCity } from "../lib/city.ts";
import { foundWords } from "../lib/found-answer.ts";
import { useInSight } from "../lib/in-sight.ts";
import { useIsPhone } from "../lib/media.ts";
import { staffFirstName } from "../lib/who.ts";
import { callPath } from "./call-path.ts";
import { callsApi, nameOf, waitingKey, type Call, type CallListed } from "./calls-api.ts";
import { Either, Place } from "./Either.tsx";
import { useAgree, useMet, type Held } from "./reviewing.ts";
import { ScorePanel, type Open } from "./ScorePanel.tsx";
import scored from "../lib/scored.module.css";
import styles from "./call-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = calls.page;
const NONE: readonly CallListed[] = [];

/** `isRead` is a call somebody reviewed, but for one reviewed while it was being read, which still waits here. */
function badgesOf({ standing }: Call, isRead: boolean): RecordHead["badges"] {
  if (isRead) return [{ words: copy.badges.reviewed, tone: STATE_TONES.call.reviewed }];
  if (standing === "rule_broken" || standing === "low")
    return [{ words: copy.badges[standing], tone: STATE_TONES.call[standing] }];
  return [];
}

const cameTo = ({ to_us: toUs, result, seconds }: Call): string =>
  toUs === null ? copy.cameTo(result, seconds) : copy.toUs({ ...toUs, result, seconds });

function useCallHead(call: Call, isRead: boolean, place: string | null): void {
  const phone = useIsPhone();
  const today = todayInIndia(apiNow());
  useRecordTitle(nameOf(call));
  useRecordHead(
    useMemo(
      () => ({
        icon: ACTION_ICONS.phone,
        badges: badgesOf(call, isRead),
        facts: [
          call.kind,
          calls.when(call.at, today),
          ...(phone ? [] : [calls.length(call.seconds), cameTo(call)]),
          ...(phone && place !== null ? [place] : []),
        ],
      }),
      [call, isRead, phone, place, today],
    ),
  );
}

function Said({ call }: { readonly call: Call }) {
  if (call.turns.length === 0) return <EmptyState look="line" line={copy.noWords} />;
  const agent = call.voice === null ? copy.assistant : callKinds.voices[call.voice];
  const person = hasName(call.person) ? firstNameOf(call.person) : nameOf(call);
  return <CallTurns turns={call.turns} agent={agent} person={person} />;
}

function Found({ found }: { readonly found: Call["found"] }) {
  if (found.every(({ answer }) => answer === null)) return null;
  return (
    <Panel titleId="call-found" title={copy.found}>
      <div className={scored.inset}>
        <DescriptionList size="close" items={found.map((each) => ({ term: each.name, details: foundWords(each) }))} />
      </div>
    </Panel>
  );
}

function Parts({ call, score }: { readonly call: Call; readonly score: ReactNode }) {
  const phone = useIsPhone();
  if (phone) {
    return (
      <>
        {score}
        <Panel titleId="call-said" title={copy.said} titleHidden>
          <Disclosure summary={copy.whole(calls.length(call.seconds))}>
            {/* The fold has the room an empty line would bring. */}
            {call.turns.length === 0 ? (
              <p className={typeLook("body", styles.quiet)}>{copy.noWords}</p>
            ) : (
              <Said call={call} />
            )}
          </Disclosure>
        </Panel>
        <Found found={call.found} />
      </>
    );
  }
  return (
    <div className={styles.page}>
      <div className={styles.column}>
        <Panel titleId="call-said" title={copy.said}>
          <div className={call.turns.length === 0 ? undefined : scored.inset}>
            <Said call={call} />
          </div>
        </Panel>
        <Found found={call.found} />
      </div>
      {score}
    </div>
  );
}

/** Its place among those waiting, with the one before and the one after; `foot` for a phone's, at the page's foot. */
function Between(props: {
  readonly read: readonly CallListed[];
  readonly at: number;
  readonly place: string;
  readonly settling: boolean;
  readonly children?: ReactNode;
}) {
  const { read, at, place, settling, children } = props;
  const way = (label: string, nth: number) => {
    const to = read[nth]?.id;
    return {
      label,
      go:
        to === undefined
          ? null
          : () => {
              go(callPath(to));
            },
    };
  };
  return (
    <Either
      className={children === undefined ? undefined : styles.across}
      before={way(copy.previous, at - 1)}
      after={way(copy.next, at + 1)}
      settling={settling}
    >
      {children ?? <Place>{place}</Place>}
    </Either>
  );
}

function CallPage(props: { readonly call: Call; readonly held: Held; readonly onCall: (call: Call) => void }) {
  const { call, held, onCall } = props;
  const phone = useIsPhone();
  const { city } = useCity();
  const [list] = useLoad(
    useCallback(() => callsApi.calls("waiting", city), [city]),
    waitingKey("waiting", city),
  );
  const { calls: read, waiting } = valueOfLoad(list) ?? { calls: NONE, waiting: 0 };
  const at = read.findIndex(({ id }) => id === call.id);
  const met = useMet(call, held);
  const { since, refused, isWaiting } = met;
  const { busy, agree } = useAgree(call, met, onCall, { read, city });
  const [open, setOpen] = useState<Open | null>(null);
  const place = isWaiting && at >= 0 ? copy.place(at + 1, waiting) : null;
  // An open drawer tells of it itself, or is left first.
  const told = open === null ? (since ?? refused) : null;
  const line = useInSight(told);
  useCallHead(call, !isWaiting, place);
  const button = call.mine && isWaiting && (
    <Button variant="primary" busy={busy} onClick={() => void agree()}>
      {call.score === null ? copy.leave : copy.agree}
    </Button>
  );
  const between = place === null ? null : { read, at, place, settling: busy };
  return (
    <div className={styles.column}>
      {told !== null && (
        <Notice tone={since === null ? "bad" : "warning"}>
          <span ref={line} role="alert">
            {since !== null &&
              copy.first(since, { who: staffFirstName, today: todayInIndia(apiNow()), own: null }) +
                (call.mine ? ` ${copy.still}` : "")}
            {since === null && refused !== null && errorText(copy.errors, refused)}
          </span>
        </Notice>
      )}
      {!phone && (
        <PageActions>
          {between !== null && <Between {...between} />}
          {button}
        </PageActions>
      )}
      <Parts call={call} score={<ScorePanel {...{ call, met, onCall, open, setOpen }} settling={busy} />} />
      {phone && (between !== null || button !== false) && (
        <BarPlace value={null}>
          <ActionBar className={styles.foot}>
            {between === null ? button : <Between {...between}>{button === false ? <span /> : button}</Between>}
          </ActionBar>
        </BarPlace>
      )}
    </div>
  );
}

export function CallScreen({ callId }: { readonly callId: string }) {
  const held: Held = useState<Held[0]>(null);
  const [loaded, retry, answered] = useLoad(
    useCallback(() => callsApi.call(callId), [callId]),
    `call ${callId}`,
  );
  const onCall = useCallback(
    (call: Call) => {
      answered({ call });
    },
    [answered],
  );
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") {
    if (loaded.notFound) return <PanelMissing line={copy.missing} />;
    return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  }
  return <CallPage call={loaded.value.call} held={held} onCall={onCall} />;
}
