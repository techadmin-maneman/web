// Beside an Instagram chat nobody is known by (docs/decisions/0414-instagram-in-the-inbox.md): the client it is linked
// to, found as a name or a number is typed, or whoever writes there saved as someone new, under the number they give.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Field } from "@maneman/ui/Field";
import { SelectField, TextField } from "@maneman/ui/FieldRows";
import { FormActions } from "@maneman/ui/FormActions";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { MobileInput } from "@maneman/ui/MobileInput";
import { Note } from "@maneman/ui/Note";
import { Refused } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { HEARD_FROM, type HeardFrom } from "@rules/policy/heard-from.ts";
import { useState } from "react";
import { care } from "../content/care.ts";
import { useAccess } from "../lib/access.ts";
import { ClientChoice, type Found } from "../tasks/index.ts";
import { careApi, type ChatThread } from "./care-api.ts";
import styles from "./care.module.css";

const copy = care.instagram;

interface LinkProps {
  readonly conversationId: string;
  /** The chat as it stands once it is somebody's, and what to say of it. */
  readonly onThread: (thread: ChatThread, said: string) => void;
}

/** A client we have: found, then linked. */
function LinkTo({ conversationId, onThread }: LinkProps) {
  const [client, setClient] = useState<Found | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const link = (personId: string) =>
    once(async () => {
      setFailure(null);
      const answer = await careApi.linkChat(conversationId, { person_id: personId });
      if (answer.ok) onThread(answer.body, copy.linked);
      else setFailure(answer);
    });
  return (
    <div>
      <ClientChoice
        inPlace
        chosen={client}
        busy={busy}
        failure={null}
        onChoose={(chosen) => {
          setFailure(null);
          setClient(chosen);
        }}
      />
      {client !== null && (
        <FormActions>
          <Button
            icon={ACTION_ICONS.check}
            variant="primary"
            size="small"
            busy={busy}
            onClick={() => void link(client.id)}
          >
            {busy ? copy.linking : copy.linkTo}
          </Button>
        </FormActions>
      )}
      <Refused failed={failure} errors={copy.errors} />
    </div>
  );
}

/** Said of one saved; of a number that was a client's already, whose, as the chat is theirs now. */
function savedWords({ conversation: { person } }: ChatThread, typed: string): string {
  return person === null || person.name === typed ? copy.saved : copy.known(person.name);
}

/** What saving waits for, the first thing missing; null once it can. */
function missingOf(name: string, mobile: string): string | null {
  if (name.trim() === "") return copy.missing.name;
  return mobile.replace(/\D/g, "").length < 10 ? copy.missing.mobile : null;
}

/** Someone new, by the number they gave. */
function SaveNew({ conversationId, onThread }: LinkProps) {
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [heard, setHeard] = useState<HeardFrom | "">("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      setFailure(null);
      const told = heard === "" ? {} : { heard_from: heard };
      const answer = await careApi.linkChat(conversationId, { name: name.trim(), mobile, ...told });
      if (answer.ok) onThread(answer.body, savedWords(answer.body, name.trim()));
      else setFailure(answer);
    });
  const missing = missingOf(name, mobile);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (missing === null) void save();
      }}
    >
      <div className={form.fields}>
        <TextField
          label={copy.name}
          className={form.wide}
          error={boxError(copy.errors, failure, "name")}
          maxLength={80}
          value={name}
          onChange={setName}
        />
        <Field label={copy.mobile} className={form.wide} error={boxError(copy.errors, failure, "mobile")}>
          {(control) => (
            <MobileInput
              {...control}
              className={styles.mobile}
              prefix="+91"
              value={mobile}
              onChange={(event) => {
                setMobile(event.target.value);
              }}
            />
          )}
        </Field>
        <SelectField
          label={copy.heard}
          className={form.wide}
          value={heard}
          choices={[["", copy.didNotSay], ...HEARD_FROM.map(({ code, label }) => [code, label] as const)]}
          onChange={(chosen) => {
            setHeard(HEARD_FROM.find(({ code }) => code === chosen)?.code ?? "");
          }}
        />
      </div>
      <FormActions>
        <SubmitButton
          busy={busy}
          disabled={missing !== null}
          aria-describedby={describedBy("save-account-missing", missing !== null)}
        >
          {busy ? copy.saving : copy.save}
        </SubmitButton>
      </FormActions>
      <Missing id="save-account-missing" what={missing} />
      <Refused failed={failure} errors={copy.errors} boxes={["name", "mobile"]} />
    </form>
  );
}

/** Both ways, for whoever may answer the chat; said to be nobody's to anyone else. */
export function LinkAccount(props: LinkProps) {
  const { mayCall } = useAccess();
  if (!mayCall("POST /api/conversations/{id}/client")) return <Note>{care.panel.noRecord}</Note>;
  return (
    <div className={styles.linkAccount}>
      <Note>{copy.link}</Note>
      {mayCall("POST /api/clients/find") && <LinkTo {...props} />}
      <SaveNew {...props} />
    </div>
  );
}
