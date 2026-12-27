// Something added, in a drawer with its act in words at the foot: a call's note (../calls/NoteDrawer.tsx), a test
// caller (../calls/KeepCaller.tsx), a file for the library (../library/AddFile.tsx). A refusal is said on the box it
// names, else above the buttons, and nothing typed is lost.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { RefusedBoxes } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import { Refused } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useId, useState, type ReactNode } from "react";
import { useUnsaved } from "./Unsaved.tsx";

type Answer<Body> = { readonly ok: true; readonly body: Body } | ({ readonly ok: false } & Failure);

export function AddFormDrawer<Body>(props: {
  readonly title: string;
  readonly sub?: string;
  readonly add: string;
  readonly errors: Readonly<Record<string, string>>;
  /** The names the API refuses the boxes by, each a Field's `box`. */
  readonly boxes: readonly string[];
  /** The boxes with no answer yet: sent so, it goes nowhere, and each says its words until it is answered. */
  readonly missing: readonly string[];
  readonly send: () => Promise<Answer<Body>>;
  readonly onAdded: (body: Body) => void;
  readonly onClose: () => void;
  /** What it holds, given the way out to somewhere else, which asks first where something typed would be lost. */
  readonly children: ReactNode | ((leave: (go: () => void) => void) => ReactNode);
}) {
  const { errors, missing } = props;
  const formId = useId();
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<Failure | null>(null);
  // As the press found it, so the keyboard goes to the first box left empty once, not again with each letter typed.
  const [incomplete, setIncomplete] = useState<Failure | null>(null);
  const { leave, close, within, question } = useUnsaved(props.onClose, refused?.code === "unconfirmed");
  const isIncomplete = incomplete !== null && missing.length > 0;
  // Each box's mark goes as it is filled.
  const marked = isIncomplete ? { code: "invalid_request", fields: missing } : refused;
  const add = () =>
    once(async () => {
      setRefused(null);
      setIncomplete(missing.length > 0 ? { code: "invalid_request", fields: missing } : null);
      if (missing.length > 0) return;
      const answer = await props.send();
      if (answer.ok) props.onAdded(answer.body);
      else setRefused(answer);
    });
  const foot = (
    <>
      <CancelButton disabled={busy} onClick={close} />
      <Button variant="primary" type="submit" form={formId} busy={busy}>
        {props.add}
      </Button>
    </>
  );
  return (
    <Drawer title={props.title} sub={props.sub} busy={busy} foot={foot} onClose={close}>
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <RefusedBoxes.Provider value={(box) => boxError(errors, marked, box)}>
          {within(typeof props.children === "function" ? props.children(leave) : props.children)}
        </RefusedBoxes.Provider>
        <Refused errors={errors} failed={isIncomplete ? incomplete : refused} boxes={props.boxes} />
      </form>
      {question}
    </Drawer>
  );
}
