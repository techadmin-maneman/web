// Free visits past Care's limit, approved or declined (docs/decisions/0143-remedies.md): asked the same way from
// Settings' list and from the task's drawer.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { api } from "../api.ts";
import { decidesVisits } from "../content/common.ts";
import { whyRefused } from "./ask.ts";

export function AskRemedy(props: {
  readonly id: string;
  readonly visits: number;
  readonly approve: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly onDone: () => void;
  readonly onNo: () => void;
}) {
  const { id, approve } = props;
  const asked = {
    yes: decidesVisits(approve, props.visits),
    onYes: () => whyRefused(props.errors, api.decideRemedy(id, approve), props.onDone),
    onNo: props.onNo,
  };
  return approve ? (
    <ConfirmSheet act="free-visits.approve" {...asked} />
  ) : (
    <ConfirmSheet act="free-visits.decline" {...asked} />
  );
}
