// The kind of a message ops wrote, changed where it reads in its drawer (./MessageDrawer.tsx). Its consent follows it, so
// another kind lets the words it had go, and they stand as new ones to approve.

import { ValueRow } from "@maneman/ui/ValueRow";
import { ReadRow } from "@maneman/ui/RecordRows";
import { PanelFailed } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { errorText } from "@maneman/web-kit/refusal";
import { consentOfOwn, OWN_MESSAGE_KINDS } from "@rules/policy/own-messages.ts";
import { adding as copy } from "../content/flow-add.ts";
import { useAccess } from "../lib/access.ts";
import type { Flow } from "./flow-view.ts";
import { messageWordsApi as api } from "./message-words-api.ts";

const CHOICES = OWN_MESSAGE_KINDS.map((kind) => [kind, copy.kinds[kind]] as const);

interface Props {
  readonly said: Flow["messages"][number];
  /** Whether anything of the flow may be changed here. */
  readonly mayEdit: boolean;
  /** Whether its words couldn't be read, which the drawer says: its "Try again" reads the kind again too. */
  readonly haveFailed?: boolean;
  /** Reads its words, and the flow, again: both tell of its kind. */
  readonly onChanged: () => Promise<void>;
}

export function KindRow({ said, mayEdit, haveFailed = false, onChanged }: Props) {
  const { mayCall } = useAccess();
  const [loaded, retry, , readAgain] = useLoad(api.own, "own messages");
  const own = valueOfLoad(loaded)?.messages.find(({ message }) => message === said.template);
  // The flow has its consent already, which only one kind brings.
  const kind = own?.kind ?? OWN_MESSAGE_KINDS.find((each) => consentOfOwn(each) === said.consent);
  if (kind === undefined) return null;
  const mayChange = mayEdit && mayCall("PATCH /api/flow-messages/{message}");
  if (!mayChange || own === undefined || own.locked || own.kind_locked) {
    return (
      <>
        <ReadRow label={copy.kind} value={copy.kinds[kind]} />
        {mayChange && !haveFailed && loaded.state === "failed" && (
          <PanelFailed onRetry={retry} requestId={loaded.requestId} />
        )}
      </>
    );
  }
  const save = async (chosen: string): Promise<string | null> => {
    const next = OWN_MESSAGE_KINDS.find((each) => each === chosen) ?? kind;
    if (next === kind) return null;
    const answer = await api.set(own.message, { name: own.name, kind: next, revision: own.revision });
    // Refused as it was changed first, it is read again, so the next press names it as it stands.
    if (answer.ok || answer.code === "superseded") await Promise.all([readAgain(), onChanged()]);
    return answer.ok ? null : errorText(copy.kindErrors, answer);
  };
  return <ValueRow kind="choice" undo={false} label={copy.kind} mayChange value={kind} choices={CHOICES} save={save} />;
}
