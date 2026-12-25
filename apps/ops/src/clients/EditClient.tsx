// "Edit client", the pencil in the head of a client's page, for Care managers and admins: their name, their second
// numbers, each with Remove, and the way to merge another record of theirs into one (./MergeClients.tsx). One drawer holds each step, so what was typed is there again on the way back
// (docs/decisions/0397-merging-two-clients.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { BackButton, CancelButton } from "@maneman/ui/CancelButton";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { TextField } from "@maneman/ui/FieldRows";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Refused } from "@maneman/ui/Refusal";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { Toast } from "@maneman/ui/Toast";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { MOST_NAME_LENGTH } from "@maneman/web-kit/names";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { clientEdit as copy } from "../content/client-edit.ts";
import { useAccess } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { useClientsFound } from "../lib/clients-found.ts";
import { phoneWords } from "../lib/phone.ts";
import { useSaid } from "../lib/said.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./edit-client.module.css";
import { FindOther, MergeFoot, TwoRecords, useMerge, type Merged } from "./MergeClients.tsx";

interface Client {
  readonly id: string;
  /** Empty for one who has given none. */
  readonly name: string;
  readonly mobile: string;
  readonly secondNumbers: readonly string[];
}

/**
 * Their name, corrected here, in the CRM and in Books. The drawer holds what is typed, and whether it is being saved.
 * Save closes it, so it waits while a number is `taking` off, whose refusal would go unsaid.
 */
function NameForm(props: {
  client: Client;
  name: string;
  onName: (name: string) => void;
  saving: ReturnType<typeof useOneAtATime>;
  taking: boolean;
  onSaved: (name: string) => void;
  onCancel: () => void;
}) {
  const { name, client } = props;
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = props.saving;
  const save = () =>
    once(async () => {
      setFailed(null);
      // Nothing changed, nothing sent.
      if (name.trim() === client.name && name.trim() !== "") {
        props.onCancel();
        return;
      }
      const answer = await clientsApi.rename(client.id, name.trim());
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
          onChange={props.onName}
        />
      </div>
      <FormActions>
        <SubmitButton busy={busy} disabled={props.taking}>
          {busy ? copy.name.saving : copy.name.save}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Refused failed={failed} errors={copy.name.errors} boxes={["name"]} />
    </form>
  );
}

type Step = "name" | "find" | "merge";

/**
 * A step of the drawer. What was pressed for it has gone, so the drawer takes the keyboard, and its new title is read;
 * again as something pressed in it goes with what it was pressed for, `holding` being what is left.
 */
function StepBody({ children, holding }: { children: ReactNode; holding?: unknown }) {
  const here = useRef<HTMLDivElement>(null);
  useEffect(() => {
    focusIfLost(here.current?.closest("dialog") ?? null);
  }, [holding]);
  return <div ref={here}>{children}</div>;
}

/** Their second numbers, each with Remove, which asks once; all wait while anything in the drawer is `sending`. */
function SecondNumbers(props: {
  client: Client;
  sending: boolean;
  onTaking: (taking: boolean) => void;
  onLeft: (numbers: readonly string[]) => void;
}) {
  const { client, onTaking } = props;
  const mayRemove = useAccess().mayCall("POST /api/clients/{id}/second-number/release");
  return client.secondNumbers.map((number) => {
    const words = phoneWords(number);
    return (
      <li key={number} className={styles.second}>
        <span className={typeLook("body", styles.secondWords)}>
          <span>{words}</span>
          <span className={typeLook("secondary")}>{copy.second.label}</span>
        </span>
        {mayRemove && (
          <DeleteAction
            beside
            tone="danger"
            name={words}
            words={copy.second.removing}
            disabled={props.sending}
            send={async () => {
              onTaking(true);
              const answer = await clientsApi.removeSecondNumber(client.id, number);
              onTaking(false);
              return answer;
            }}
            refusal={(code) => errorText(copy.second.errors, { code })}
            onDeleted={(body) => {
              props.onLeft(body.second_numbers);
            }}
          />
        )}
      </li>
    );
  });
}

/** The first step: their name, their second numbers, and the way to their other record. While one is sent, all wait. */
function NameStep(
  props: Omit<Parameters<typeof NameForm>[0], "taking"> & {
    onFind: (() => void) | null;
    onNumbers: (left: readonly string[]) => void;
  },
) {
  const { onFind, onNumbers, ...form } = props;
  const { secondNumbers } = form.client;
  const [taking, setTaking] = useState(false);
  const sending = form.saving[0] || taking;
  return (
    <StepBody holding={secondNumbers}>
      <NameForm {...form} taking={taking} />
      {(secondNumbers.length > 0 || onFind !== null) && (
        <ListRows className={styles.other}>
          <SecondNumbers client={form.client} sending={sending} onTaking={setTaking} onLeft={onNumbers} />
          {onFind !== null && (
            <ListRow title={copy.merge.open} meta={copy.merge.when} disabled={sending} onClick={onFind} />
          )}
        </ListRows>
      )}
    </StepBody>
  );
}

function EditDrawer(props: {
  client: Client;
  onClose: () => void;
  onNamed: (name: string) => void;
  onNumbers: (left: readonly string[]) => void;
  onMerged: (merged: Merged) => void;
}) {
  const { client, onClose } = props;
  const mayMerge = useAccess().mayCall("POST /api/clients/{id}/merge");
  const [step, setStep] = useState<Step>("name");
  const [name, setName] = useState(client.name);
  const saving = useOneAtATime();
  const [text, setText] = useState("");
  const found = useClientsFound(text, mayMerge, client.id);
  const merge = useMerge(client.id, props.onMerged);
  const to = (next: Step) => () => {
    setStep(next);
  };
  if (step === "merge")
    return (
      <FormDrawer
        title={copy.merge.title}
        busy={merge.busy}
        onClose={onClose}
        foot={<MergeFoot merge={merge} onBack={to("find")} />}
      >
        <StepBody>
          <TwoRecords merge={merge} />
        </StepBody>
      </FormDrawer>
    );
  if (step === "find")
    return (
      <FormDrawer
        title={copy.merge.with(calledOf(client.name, client.mobile))}
        onClose={onClose}
        foot={<BackButton onClick={to("name")} />}
      >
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
    <FormDrawer title={copy.open} busy={saving[0]} onClose={onClose}>
      <NameStep
        client={client}
        name={name}
        onName={setName}
        saving={saving}
        onSaved={props.onNamed}
        onCancel={onClose}
        onNumbers={props.onNumbers}
        onFind={mayMerge ? to("find") : null}
      />
    </FormDrawer>
  );
}

/** The head's pencil and its drawer; nothing for whoever may not correct a name. */
export function EditClient(props: {
  client: Client;
  onNamed: (name: string) => void;
  onNumbers: (left: readonly string[]) => void;
  onMerged: (merged: Merged) => void;
}) {
  const mayEdit = useAccess().mayCall("POST /api/clients/{id}/name");
  const [open, setOpen] = useState(false);
  const [said, say] = useSaid();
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
          say(null);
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
            say(copy.name.saved);
            close();
          }}
          onNumbers={(left) => {
            props.onNumbers(left);
            say(copy.second.removed);
          }}
          onMerged={props.onMerged}
        />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </>
  );
}
