// A flow switched off, with what becomes of whoever is in it, and one switched on where another starts from the same
// thing, each asked before it is done (./FlowActions.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Segmented } from "@maneman/ui/Segmented";
import { useState } from "react";
import { editing as words } from "../content/flow-drawers.ts";
import styles from "./flow-screen.module.css";
import type { Flow, FlowView } from "./flow-view.ts";
import { useSharing, type Others } from "./SharedStarts.tsx";

const { turn } = words;
const CHOICES = [
  ["finish", turn.choices.finish],
  ["stop", turn.choices.stop],
] as const;

interface SwitchProps {
  readonly busy: boolean;
  readonly refusal: string | null;
  readonly onClose: () => void;
}

/** Whoever is in the flow finishes it, or is stopped too; with nobody in it there is only a yes to ask. */
export function SwitchOff(props: SwitchProps & { readonly flow: Flow; readonly off: (stopsThem: boolean) => void }) {
  const { flow, busy, refusal, off, onClose } = props;
  const [them, setThem] = useState<"finish" | "stop">("finish");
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
      <CancelButton size="small" disabled={busy} onClick={onClose} />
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

/** Opened only once the server says another flow starts then too: which do is read here. `on` answers whether it was. */
export function SwitchOn(
  props: SwitchProps & { readonly live: FlowView; readonly on: (others: Others) => Promise<boolean> },
) {
  const { live, busy, refusal, on, onClose } = props;
  const sharing = useSharing({ flow: live, was: null, now: live.definition, goesOn: true, busy });
  const send = async () => {
    const others = sharing.choose();
    if (others !== null && !(await on(others))) await sharing.reread();
  };
  const foot = (
    <>
      <Button
        variant="primary"
        size="small"
        busy={busy}
        disabled={!sharing.isRead}
        icon={ACTION_ICONS.power}
        onClick={() => void send()}
      >
        {turn.on}
      </Button>
      <CancelButton size="small" disabled={busy} onClick={onClose} />
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <FormDrawer title={turn.on} sub={live.name} busy={busy} foot={foot} onClose={onClose}>
      {sharing.section}
    </FormDrawer>
  );
}
