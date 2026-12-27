// The button that adds a line of what is ordered or sent (./ItemLine.tsx), beneath the lines; marked, as an empty box is,
// where a press of the form's own button found no line at all.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { FormActions } from "@maneman/ui/FormActions";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { useId, type RefObject } from "react";

export function AddLine(props: {
  readonly ref: RefObject<HTMLButtonElement | null>;
  /** What to add, once a press found none; null until then. */
  readonly missing: string | null;
  readonly onAdd: () => void;
  readonly children: string;
}) {
  const { missing } = props;
  const why = useId();
  return (
    <div data-missing={missing === null ? undefined : ""}>
      <FormActions>
        <Button
          ref={props.ref}
          icon={VERBS.add}
          variant="secondary"
          aria-describedby={missing === null ? undefined : why}
          onClick={props.onAdd}
        >
          {props.children}
        </Button>
      </FormActions>
      {missing !== null && (
        <InlineMessage tone="error" id={why}>
          {missing}
        </InlineMessage>
      )}
    </div>
  );
}
