// "Edit client", the pencil in the head of a client's page, for Care managers and admins: their name, and beneath it
// the way to merge another record of theirs into one (./MergeClients.tsx). One drawer holds each step, so what was
// searched for is there again on the way back (docs/decisions/0397-merging-two-clients.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { TextField } from "@maneman/ui/FieldRows";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Refused } from "@maneman/ui/Refusal";
import form from "@maneman/ui/forms.module.css";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { Toast } from "@maneman/ui/Toast";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { MOST_NAME_LENGTH } from "@maneman/web-kit/names";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { clientEdit as copy } from "../content/client-edit.ts";
import { useAccess } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { useClientsFound } from "../lib/clients-found.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./edit-client.module.css";
import { FindOther, MergeActions, TwoRecords, useMerge, type Merged } from "./MergeClients.tsx";

interface Client {
  readonly id: string;
  /** Empty for one who has given none. */
  readonly name: string;
  readonly mobile: string;
}

/** Their name, corrected here, in the CRM and in Books. */
function NameForm(props: { client: Client; onSaved: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(props.client.name);
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      setFailed(null);
      // Nothing changed, nothing sent.
      if (name.trim() === props.client.name && name.trim() !== "") {
        props.onCancel();
        return;
      }
      const answer = await clientsApi.rename(props.client.id, name.trim());
      if (answer.ok) props.onSaved(answer.body.name);
      else setFailed(answer);
    });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className={form.fields}>
        <TextField
          label={copy.name.label}
          error={boxError(copy.name.errors, failed, "name")}
          maxLength={MOST_NAME_LENGTH}
          value={name}
          onChange={setName}
        />
      </div>
      <FormActions>
        <SubmitButton busy={busy}>{busy ? copy.name.saving : copy.name.save}</SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Refused failed={failed} errors={copy.name.errors} boxes={["name"]} />
    </form>
  );
}

type Step = "name" | "find" | "merge";

function EditDrawer(props: {
  client: Client;
  onClose: () => void;
  onNamed: (name: string) => void;
  onMerged: (merged: Merged) => void;
}) {
  const { client } = props;
  const mayMerge = useAccess().mayCall("POST /api/clients/{id}/merge");
  const [step, setStep] = useState<Step>("name");
  const [text, setText] = useState("");
  const found = useClientsFound(text, mayMerge, client.id);
  const merge = useMerge(client.id, props.onMerged);
  if (step === "merge")
    return (
      <FormDrawer
        title={copy.merge.title}
        busy={merge.busy}
        onClose={props.onClose}
        foot={
          <MergeActions
            merge={merge}
            onBack={() => {
              setStep("find");
            }}
          />
        }
      >
        <TwoRecords merge={merge} />
      </FormDrawer>
    );
  if (step === "find")
    return (
      <FormDrawer title={copy.merge.with(calledOf(client.name, client.mobile))} onClose={props.onClose}>
        <FindOther
          text={text}
          onText={setText}
          found={found}
          onPick={(other) => {
            setStep("merge");
            void merge.pick(other);
          }}
        />
      </FormDrawer>
    );
  return (
    <FormDrawer title={copy.open} onClose={props.onClose}>
      <NameForm client={client} onSaved={props.onNamed} onCancel={props.onClose} />
      {mayMerge && (
        <ListRows className={styles.other}>
          <ListRow
            title={copy.merge.open}
            meta={copy.merge.when}
            onClick={() => {
              setStep("find");
            }}
          />
        </ListRows>
      )}
    </FormDrawer>
  );
}

/** The head's pencil and its drawer; nothing for whoever may not correct a name. */
export function EditClient(props: {
  client: Client;
  onNamed: (name: string) => void;
  onMerged: (merged: Merged) => void;
}) {
  const mayEdit = useAccess().mayCall("POST /api/clients/{id}/name");
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const { opener } = useAskFocus(open);
  const close = () => {
    setOpen(false);
  };
  if (!mayEdit) return null;
  return (
    <>
      <Button
        ref={opener}
        icon={ACTION_ICONS.pencil}
        variant="outline"
        size="small"
        onClick={() => {
          setSaved(false);
          setOpen(true);
        }}
      >
        {copy.open}
      </Button>
      {open && (
        <EditDrawer
          client={props.client}
          onClose={close}
          onNamed={(name) => {
            props.onNamed(name);
            setSaved(true);
            close();
          }}
          onMerged={props.onMerged}
        />
      )}
      {saved && <Toast>{copy.name.saved}</Toast>}
    </>
  );
}
