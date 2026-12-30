// "Not a client", beside Close in a chat's head (docs/decisions/0396-whoever-writes-is-a-lead.md): whoever wrote is a
// supplier or a wrong number, so they are taken off the leads and the chat closes. Pressed again, it all comes back.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Failure } from "@maneman/web-kit/refusal";
import { care } from "../content/care.ts";
import { markRecent } from "../lib/client-search.ts";
import { careApi, type ChatThread } from "./care-api.ts";

const copy = care.notAClient;

/** Why a mark did not go through, and the press again. */
export interface NotMarked extends Failure {
  readonly again: () => void;
}

export function NotAClient(props: {
  readonly conversationId: string;
  readonly marked: boolean;
  readonly onThread: (thread: ChatThread, said: string) => void;
  readonly onRefused: (refused: NotMarked | null) => void;
}) {
  const { marked } = props;
  const [busy, once] = useOneAtATime();
  const press = () =>
    once(async () => {
      props.onRefused(null);
      const answer = await careApi.notAClient(props.conversationId, !marked);
      if (!answer.ok) {
        props.onRefused({ code: answer.code, fields: answer.fields, again: () => void press() });
        return;
      }
      const { person, not_a_client: isNow } = answer.body.conversation;
      if (person !== null) markRecent(person.id, isNow === true);
      props.onThread(answer.body, marked ? copy.aLeadAgain : copy.marked);
    });
  return (
    <Button
      icon={VERBS.takeOut}
      variant="secondary"
      chosen={marked}
      size="small"
      aria-pressed={marked}
      busy={busy}
      onClick={() => void press()}
    >
      {copy.label}
    </Button>
  );
}
