// A new record's few boxes and its Add (docs/decisions/0212-editing-in-place.md): Enter or Add sends it, Cancel puts
// it away. A refusal is said on the box it names, else under the form, and nothing typed is lost.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "./Button.tsx";
import { CancelButton } from "./CancelButton.tsx";
import { Fieldset, RefusedBoxes } from "./Field.tsx";
import { useOneAtATime } from "./useOneAtATime.ts";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useContext, useMemo, useState, type ReactNode } from "react";
import { FormActions } from "./FormActions.tsx";
import { InDrawer } from "./FormDrawer.tsx";
import { FormRefusal } from "./Refusal.tsx";
import form from "./forms.module.css";

type Answer<Body> = { readonly ok: true; readonly body: Body } | ({ readonly ok: false } & Failure);

export function AddForm<Body>(props: {
  /** What it adds: "Add a consumable". */
  readonly title: string;
  /** Its panel's title already says what it adds, so the form's own is read aloud only. */
  readonly titledByPanel?: boolean;
  readonly words: { readonly add: string };
  readonly errors: Readonly<Record<string, string>>;
  /** The names the API refuses the boxes by, each a Field's `box`, which says its own refusal. */
  readonly boxes: readonly string[];
  /**
   * The box with no answer yet that the form cannot go without, or several, by names among `boxes`. Sent so, it goes
   * nowhere, and each says its words until it is answered.
   */
  readonly missing?: string | readonly string[] | null;
  readonly send: () => Promise<Answer<Body>>;
  readonly onAdded: (body: Body) => void | Promise<void>;
  /** Null where there is nothing to go back to, as for a list's first item. */
  readonly onCancel: (() => void) | null;
  readonly children: ReactNode;
}) {
  const inDrawer = useContext(InDrawer);
  const [busy, once] = useOneAtATime();
  const missing = [props.missing ?? []].flat().join(" ");
  const [refused, setFailed] = useState<Failure | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const failed = useMemo(
    () => (incomplete && missing !== "" ? { code: "invalid_request", fields: missing.split(" ") } : refused),
    [incomplete, missing, refused],
  );
  const add = () =>
    once(async () => {
      setFailed(null);
      setIncomplete(missing !== "");
      if (missing !== "") return;
      const answer = await props.send();
      if (!answer.ok) {
        setFailed(answer);
        return;
      }
      await props.onAdded(answer.body);
    });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <Fieldset
        className={inDrawer ? form.inDrawer : form.group}
        legend={props.title}
        legendLook={inDrawer || props.titledByPanel === true ? "hidden" : "title"}
      >
        <RefusedBoxes.Provider value={(box) => boxError(props.errors, failed, box)}>
          {props.children}
        </RefusedBoxes.Provider>
        <FormActions>
          <Button variant="primary" size="small" type="submit" busy={busy} icon={ACTION_ICONS.plus}>
            {props.words.add}
          </Button>
          {props.onCancel !== null && <CancelButton disabled={busy} onClick={props.onCancel} />}
        </FormActions>
        <FormRefusal className={form.error} errors={props.errors} failure={failed} boxes={props.boxes} />
      </Fieldset>
    </form>
  );
}
