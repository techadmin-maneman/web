// A question whose act needs only a reason (@maneman/ui/ConfirmSheet): its box stands in the question, and nothing is
// sent until it is filled.

import { ConfirmSheet, type QuestionProps } from "@maneman/ui/ConfirmSheet";
import { Field, TextInput } from "@maneman/ui/Field";
import { useMissing } from "@maneman/ui/useMissing";
import { useState } from "react";

export function AskWhy(
  props: Pick<QuestionProps, "act" | "yes" | "title" | "body" | "no" | "tone" | "step" | "onNo"> & {
    /** The box's words. */
    readonly label: string;
    /** The longest reason the API takes. */
    readonly most?: number;
    readonly onYes: (why: string) => Promise<string | null>;
  },
) {
  const { label, most = 200, onYes, ...asked } = props;
  const [why, setWhy] = useState("");
  const missing = useMissing({ why: why.trim() === "" ? "" : null });
  return (
    <ConfirmSheet {...asked} act={props.act} press={missing.press} onYes={() => onYes(why.trim())}>
      <Field label={label} error={missing.at("why")}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={most}
            value={why}
            onChange={(event) => {
              setWhy(event.target.value);
            }}
          />
        )}
      </Field>
    </ConfirmSheet>
  );
}
