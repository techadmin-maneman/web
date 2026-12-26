// What is added to a call, in a drawer with its act in words at the foot: a note (./NoteDrawer.tsx), a test caller
// (./KeepCaller.tsx). A refusal is said on the box it names, else above the buttons, and nothing typed is lost.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { RefusedBoxes } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { FormRefusal } from "@maneman/ui/Refusal";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useId, useState, type ReactNode } from "react";
import { useUnsaved } from "../lib/Unsaved.tsx";

type Answer<Body> = { readonly ok: true; readonly body: Body } | ({ readonly ok: false } & Failure);

export function AddDrawer<Body>(props: {
  readonly title: string;
  readonly sub: string;
  readonly add: string;
  readonly errors: Readonly<Record<string, string>>;
  /** The names the API refuses the boxes by, each a Field's `box`. */
  readonly boxes: readonly string[];
  /** The boxes with no answer yet: sent so, it goes nowhere, and each says its words until it is answered. */
  readonly missing: readonly string[];
  readonly send: () => Promise<Answer<Body>>;
  readonly onAdded: (body: Body) => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { errors, missing } = props;
  const formId = useId();
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<Failure | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const { close, within, question } = useUnsaved(props.onClose);
  const failed = incomplete && missing.length > 0 ? { code: "invalid_request", fields: missing } : refused;
  const add = () =>
    once(async () => {
      setRefused(null);
      setIncomplete(missing.length > 0);
      if (missing.length > 0) return;
      const answer = await props.send();
      if (answer.ok) props.onAdded(answer.body);
      else setRefused(answer);
    });
  const foot = (
    <>
      <Button variant="primary" size="small" type="submit" form={formId} busy={busy}>
        {props.add}
      </Button>
      <CancelButton disabled={busy} onClick={close} />
    </>
  );
  return (
    <FormDrawer title={props.title} sub={props.sub} busy={busy} foot={foot} onClose={close}>
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <RefusedBoxes.Provider value={(box) => boxError(errors, failed, box)}>
          {within(props.children)}
        </RefusedBoxes.Provider>
        <FormRefusal className={form.error} errors={errors} failure={failed} boxes={props.boxes} />
      </form>
      {question}
    </FormDrawer>
  );
}
