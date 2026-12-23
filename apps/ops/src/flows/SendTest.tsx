// A step's words tried on one of the team, by WhatsApp or by phone, in the language chosen; never on a client.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import { useState, type ReactNode } from "react";
import { said as copy } from "../content/said.ts";
import { KeySelect } from "./KeySelect.tsx";
import { LANGUAGES, type Language } from "./said.ts";
import styles from "./said.module.css";

interface Props {
  readonly name: string;
  /** Who it may go to: each by what the server knows them by, never a number, and their name. */
  readonly people: readonly (readonly [id: string, name: string])[];
  /** The languages its words are written in. */
  readonly languages: readonly Language[];
  /** Null once it is on its way, else why it is not. */
  readonly send: (to: string, language: Language) => Promise<string | null>;
  /** What stands above the boxes while it is on its way, as "Calling Neha". */
  readonly sending?: (who: string) => ReactNode;
  readonly onSent: (who: string) => void;
  readonly onClose: () => void;
}

export function SendTest({ name, people, languages, send, sending, onSent, onClose }: Props) {
  const [to, setTo] = useState("");
  const [language, setLanguage] = useState<Language>(languages[0] ?? "en");
  const [isMissing, setMissing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const who = people.find(([id]) => id === to)?.[1] ?? "";
  const submit = () =>
    once(async () => {
      setRefusal(null);
      setMissing(to === "");
      if (to === "") return;
      const why = await send(to, language);
      if (why === null) onSent(who);
      else setRefusal(why);
    });
  if (people.length === 0) {
    return (
      <FormDrawer title={copy.test.title} sub={name} foot={<CancelButton onClick={onClose} />} onClose={onClose}>
        <div className={styles.note}>
          <Notice tone="warning">{copy.test.nobody}</Notice>
        </div>
      </FormDrawer>
    );
  }
  const foot = (
    <>
      <Button variant="primary" size="small" busy={busy} onClick={() => void submit()}>
        {copy.test.send}
      </Button>
      <CancelButton disabled={busy} onClick={onClose} />
    </>
  );
  return (
    <FormDrawer title={copy.test.title} sub={name} busy={busy} foot={foot} onClose={onClose}>
      {busy && sending !== undefined && <div className={styles.note}>{sending(who)}</div>}
      {refusal !== null && (
        <div className={styles.note}>
          <Notice tone="bad">
            <span role="alert">{refusal}</span>
          </Notice>
        </div>
      )}
      <div className={form.fields}>
        <Field label={copy.test.to} className={form.field} error={isMissing ? copy.test.missing : null} announce>
          {(control) => (
            <KeySelect
              control={control}
              disabled={busy}
              value={to}
              choices={people}
              onChange={(next) => {
                setTo(next);
                setMissing(false);
              }}
            />
          )}
        </Field>
        <Field label={copy.language} className={form.field}>
          {(control) => (
            <KeySelect
              control={control}
              disabled={busy}
              value={language}
              choices={LANGUAGES.filter(([each]) => languages.includes(each))}
              onChange={(next) => {
                setLanguage(next === "hi" ? "hi" : "en");
              }}
            />
          )}
        </Field>
      </div>
    </FormDrawer>
  );
}
