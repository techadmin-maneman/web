// A flow given another name, and one copied under a name of its own, each in the drawer its page's head opens
// (./FlowActions.tsx).

import { AddForm } from "@maneman/ui/AddForm";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, RefusedBoxes, TextInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { FormRefusal } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { LONGEST_NAME } from "@rules/policy/flow-edits.ts";
import { useState } from "react";
import { making as copy } from "../content/flow-making.ts";
import { flowPath, go } from "../route.ts";
import { copyFlow } from "./copying.ts";
import type { Flow } from "./flow-view.ts";
import { flowsApi } from "./flows-api.ts";
import { sayAt } from "./just-made.ts";

const NO_NAME: Failure = { code: "invalid_request", fields: ["name"] };

export function NameBox({ name, onName }: { name: string; onName: (name: string) => void }) {
  return (
    <Field label={copy.name} className={form.field} box="name">
      {(control) => (
        <TextInput
          {...control}
          maxLength={LONGEST_NAME}
          value={name}
          onChange={({ target }) => {
            onName(target.value);
          }}
        />
      )}
    </Field>
  );
}

interface NamingProps {
  readonly flow: Flow;
  readonly onClose: () => void;
}

export function RenameFlow(
  props: NamingProps & { readonly reread: () => Promise<void>; readonly onRenamed: () => Promise<void> },
) {
  const { flow, onClose, reread, onRenamed } = props;
  const [name, setName] = useState(flow.name);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const given = name.trim();
  const send = () =>
    once(async () => {
      setFailure(given === "" ? NO_NAME : null);
      if (given === "") return;
      if (given === flow.name) {
        onClose();
        return;
      }
      const answer = await flowsApi.rename(flow.id, { was: flow.name, name: given });
      if (answer.ok) {
        await onRenamed();
        return;
      }
      setFailure(answer);
      // Read again, so that the name it has now is the one the next press gives up.
      if (answer.code === "superseded") await reread();
    });
  return (
    <FormDrawer title={copy.rename} sub={flow.name} busy={busy} onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <RefusedBoxes.Provider value={(box) => boxError(copy.renameErrors, failure, box)}>
          <NameBox name={name} onName={setName} />
        </RefusedBoxes.Provider>
        <FormActions>
          <Button type="submit" variant="primary" busy={busy}>
            {copy.rename}
          </Button>
          <CancelButton disabled={busy} onClick={onClose} />
        </FormActions>
        <FormRefusal className={form.error} errors={copy.renameErrors} failure={failure} boxes={["name"]} />
      </form>
    </FormDrawer>
  );
}

/** The name a copy is offered: the flow's own, cut where the longest name leaves no room to say it is one. */
const copiedName = (name: string): string => copy.copyName(name.slice(0, LONGEST_NAME - copy.copyName("").length));

export function CopyFlow({ flow, onClose }: NamingProps) {
  const [name, setName] = useState(() => copiedName(flow.name));
  return (
    <FormDrawer title={copy.copy} sub={flow.name} onClose={onClose}>
      <AddForm
        title={copy.copy}
        words={{ add: copy.copy }}
        errors={copy.errors}
        boxes={["name"]}
        missing={name.trim() === "" ? "name" : null}
        send={() => copyFlow(flow.id, name.trim())}
        onAdded={({ flow: copied }) => {
          const path = flowPath(copied.id);
          sayAt(path, copy.copied);
          go(path);
        }}
        onCancel={onClose}
      >
        <NameBox name={name} onName={setName} />
      </AddForm>
    </FormDrawer>
  );
}
