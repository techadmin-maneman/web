// A flow's own actions, at the right of its page's head: switched off or on, and its draft discarded.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { Segmented } from "@maneman/ui/Segmented";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { editing as words } from "../content/flow-drawers.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import type { Flow } from "./flow-view.ts";
import { flowsApi } from "./flows-api.ts";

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
        {() => <Segmented label={turn.inIt(inIt)} options={CHOICES} value={them} onChange={setThem} />}
      </Field>
    </FormDrawer>
  );
}

/** What is asked before it is done, and what came of it: a drawer stays open while it is sent, a sheet does not. */
function useAsked(flow: Flow, reread: () => Promise<void>) {
  const [asked, setAsked] = useState<"off" | "discard" | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const inDrawer = asked === "off" && (flow.in_it ?? 0) > 0;
  const ask = (what: "off" | "discard" | null) => () => {
    setRefusal(null);
    setAsked(what);
  };
  const send = (call: () => Promise<Sent>) =>
    void once(async () => {
      setRefusal(null);
      if (!inDrawer) setAsked(null);
      const answer = await call();
      if (!answer.ok) {
        setRefusal(errorText(words.errors, answer));
        return;
      }
      setAsked(null);
      await reread();
    });
  return { asked, ask, send, busy, refusal, inDrawer };
}

export function FlowActions({ flow, reread }: { flow: Flow; reread: () => Promise<void> }) {
  const may = useAccess().mayCall("POST /api/flows/{id}/switch");
  const { asked, ask, send, busy, refusal, inDrawer } = useAsked(flow, reread);
  if (!may || flow.locked) return null;
  const { discard, turn } = words;
  const { mark } = flow;
  const changes = flow.draft_state?.changes.length ?? 0;
  const hasDraft = flow.versions.some((version) => version.published_at === null);
  const turned = (on: boolean, stopsThem: boolean) => {
    send(() => flowsApi.turn(flow.id, { on, stop_them: stopsThem }));
  };
  return (
    <>
      <PageActions>
        <Button
          variant="outline"
          size="small"
          busy={busy}
          icon={flow.on ? ACTION_ICONS.powerOff : ACTION_ICONS.power}
          onClick={
            flow.on
              ? ask("off")
              : () => {
                  turned(true, false);
                }
          }
        >
          {flow.on ? turn.off : turn.on}
        </Button>
        {hasDraft && mark !== null && (
          <Button variant="outline" size="small" busy={busy} icon={ACTION_ICONS.undo2} onClick={ask("discard")}>
            {discard.button}
          </Button>
        )}
      </PageActions>
      {refusal !== null && !inDrawer && <Notice tone="bad">{refusal}</Notice>}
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
          no={discard.keep}
          onYes={() => {
            send(() => flowsApi.discard(flow.id, mark));
          }}
          onNo={ask(null)}
        />
      )}
    </>
  );
}
