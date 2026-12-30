// Free visits past Care's limit, approved or declined (docs/decisions/0143-remedies.md): asked the same way from
// Settings' list and from the task's drawer.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { dataChanged } from "@maneman/ui/useLoad";
import { errorText } from "@maneman/web-kit/refusal";
import { api } from "../api.ts";
import { decidesVisits } from "../content/common.ts";

export function AskRemedy(props: {
  readonly id: string;
  readonly visits: number;
  readonly approve: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly onDone: () => void;
  readonly onNo: () => void;
}) {
  const { id, visits, approve, onNo } = props;
  const decide = async () => {
    const answer = await api.decideRemedy(id, approve);
    if (answer.ok) {
      props.onDone();
      return null;
    }
    // Decided by someone else: the page is read again once the question, which says so, is closed.
    if (answer.code === "not_found") dataChanged();
    return errorText(props.errors, answer);
  };
  const asked = { yes: decidesVisits(approve, visits), onYes: decide, onNo };
  return approve ? (
    <ConfirmSheet act="free-visits.approve" {...asked} />
  ) : (
    <ConfirmSheet act="free-visits.decline" {...asked} />
  );
}
