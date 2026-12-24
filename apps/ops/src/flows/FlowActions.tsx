// A flow's own actions, at the right of its page's head: switched off or on, and its draft discarded or published.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { Segmented } from "@maneman/ui/Segmented";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useMemo, useState } from "react";
import { editing as words } from "../content/flow-drawers.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import styles from "./flow-screen.module.css";
import { viewOf, type Flow } from "./flow-view.ts";
import { flowsApi } from "./flows-api.ts";
import { focusHead } from "./focus-head.ts";
import { PublishDrawer } from "./PublishDrawer.tsx";

type Asked = "off" | "discard" | "publish";
type Sent = { readonly ok: true } | ({ readonly ok: false } & Failure);
const CHOICES = [
  ["finish", words.turn.choices.finish],
  ["stop", words.turn.choices.stop],
] as const;

interface OffProps {
  readonly flow: Flow;
  readonly busy: boolean;
  readonly refusal: string | null;
  readonly off: (stopsThem: boolean) => void;
  readonly onClose: () => void;
}

/** Whoever is in the flow finishes it, or is stopped too; with nobody in it there is only a yes to ask. */
function SwitchOff({ flow, busy, refusal, off, onClose }: OffProps) {
  const [them, setThem] = useState<"finish" | "stop">("finish");
  const { turn } = words;
  const inIt = flow.in_it ?? 0;
  if (inIt === 0) {
    return (
      <ConfirmSheet
        title={turn.asks}
        body={turn.body}
        yes={turn.off}
        no={turn.keep}
        onYes={() => {
          off(false);
        }}
        onNo={onClose}
      />
    );
  }
  const foot = (
    <>
      <Button
        variant="primary"
        size="small"
        busy={busy}
        onClick={() => {
          off(them === "stop");
        }}
      >
        {turn.off}
      </Button>
      <CancelButton disabled={busy} onClick={onClose} />
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <FormDrawer title={turn.off} sub={flow.name} busy={busy} foot={foot} onClose={onClose}>
      <Field label={turn.inIt(inIt)}>
        {() => (
          <Segmented
            className={styles.choice}
            label={turn.inIt(inIt)}
            options={CHOICES}
            value={them}
            onChange={setThem}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

/** What is asked before it is done, and what came of it: a drawer stays open while it is sent, a sheet does not. */
function useAsked(flow: Flow, isPublishable: boolean, reread: () => Promise<void>) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [isMoved, setMoved] = useState(false);
  const [done, setDone] = useState({ times: 0, words: "" });
  const [busy, once] = useOneAtATime();
  // Someone else published or discarded it: the drawer goes, and does not open by itself at the next change.
  if (asked === "publish" && !isPublishable) setAsked(null);
  const inDrawer = asked === "publish" || (asked === "off" && (flow.in_it ?? 0) > 0);
  const ask = (what: Asked | null) => () => {
    setRefusal(null);
    setMoved(false);
    setAsked(what);
  };
  const didIt = async (said: string) => {
    setAsked(null);
    setDone(({ times }) => ({ times: times + 1, words: said }));
    await reread();
    focusHead();
  };
  const send = (call: () => Promise<Sent>, said: string) =>
    void once(async () => {
      setRefusal(null);
      if (!inDrawer) setAsked(null);
      const answer = await call();
      if (!answer.ok) {
        setRefusal(errorText(words.errors, answer));
        return;
      }
      await didIt(said);
    });
  /** Refused as the flow is no longer as it was read: read again, so that the drawer says what is so now. */
  const publish = (mark: string) =>
    void once(async () => {
      setRefusal(null);
      setMoved(false);
      const answer = await flowsApi.publish(flow.id, mark);
      if (answer.ok) {
        await didIt(words.publish.done);
        return;
      }
      if (answer.code === "superseded") setMoved(true);
      else setRefusal(errorText(words.errors, answer));
      if (answer.status === 409) await reread();
    });
  return { asked, ask, send, publish, done, isMoved, busy, refusal, inDrawer };
}

function SwitchButton(props: { isOn: boolean; busy: boolean; off: () => void; on: () => void }) {
  const { isOn, busy, off, on } = props;
  return (
    <Button
      variant="outline"
      size="small"
      busy={busy}
      icon={isOn ? ACTION_ICONS.powerOff : ACTION_ICONS.power}
      onClick={isOn ? off : on}
    >
      {isOn ? words.turn.off : words.turn.on}
    </Button>
  );
}

/** What the drawer that publishes a flow reads; null where there is nothing to publish, or it cannot be read. */
function publishable(flow: Flow) {
  const { draft_state: state } = flow;
  const [live, draft] = [viewOf(flow, "live"), viewOf(flow, "draft")];
  if (state === null || state.changes.length === 0 || live === null || draft === null) return null;
  return { state, live, draft };
}

/** What came of a press, for a screen reader too. */
const Said = ({ tone, children }: { tone: "bad" | "warning"; children: string }) => (
  <Notice tone={tone}>
    <span role="alert">{children}</span>
  </Notice>
);

export function FlowActions({ flow, reread }: { flow: Flow; reread: () => Promise<void> }) {
  const may = useAccess().mayCall("POST /api/flows/{id}/switch");
  const ready = useMemo(() => publishable(flow), [flow]);
  const acts = useAsked(flow, ready !== null, reread);
  const { asked, ask, send, publish, done, isMoved, busy, refusal, inDrawer } = acts;
  if (!may || flow.locked) return null;
  const { discard } = words;
  const { mark } = flow;
  const changes = flow.draft_state?.changes.length ?? 0;
  const hasDraft = flow.versions.some((version) => version.published_at === null);
  const turned = (on: boolean, stopsThem: boolean) => {
    send(() => flowsApi.turn(flow.id, { on, stop_them: stopsThem }), words.turn.done[on ? "on" : "off"]);
  };
  return (
    <>
      <PageActions>
        <SwitchButton
          isOn={flow.on}
          busy={busy}
          off={ask("off")}
          on={() => {
            turned(true, false);
          }}
        />
        {hasDraft && mark !== null && (
          <Button variant="outline" size="small" busy={busy} icon={ACTION_ICONS.undo2} onClick={ask("discard")}>
            {discard.button}
          </Button>
        )}
        {ready !== null && mark !== null && (
          <Button variant="primary" size="small" busy={busy} icon={ACTION_ICONS.rocket} onClick={ask("publish")}>
            {words.publish.button}
          </Button>
        )}
      </PageActions>
      {refusal !== null && !inDrawer && <Said tone="bad">{refusal}</Said>}
      {isMoved && ready === null && <Said tone="warning">{words.publish.gone}</Said>}
      {done.times > 0 && <Toast key={done.times}>{done.words}</Toast>}
      {asked === "publish" && ready !== null && mark !== null && (
        <PublishDrawer
          {...ready}
          isMoved={isMoved}
          busy={busy}
          refusal={refusal}
          reread={reread}
          onPublish={() => {
            publish(mark);
          }}
          onClose={ask(null)}
        />
      )}
      {asked === "off" && (
        <SwitchOff
          flow={flow}
          busy={busy}
          refusal={refusal}
          off={(stopsThem) => {
            turned(false, stopsThem);
          }}
          onClose={ask(null)}
        />
      )}
      {asked === "discard" && mark !== null && (
        <ConfirmSheet
          title={discard.asks(changes)}
          body={discard.body}
          yes={discard.button}
          no={discard.keep(changes)}
          onYes={() => {
            send(() => flowsApi.discard(flow.id, mark), discard.done);
          }}
          onNo={ask(null)}
        />
      )}
    </>
  );
}
