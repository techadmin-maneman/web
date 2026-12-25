// "Not a client", beside Close in a chat's head (docs/decisions/0396-whoever-writes-is-a-lead.md): whoever wrote is a
// supplier or a wrong number, so they are taken off the leads and the chat closes. Pressed again, it all comes back.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Failure } from "@maneman/web-kit/refusal";
import { care } from "../content/care.ts";
import { markRecent } from "../lib/client-search.ts";
import { careApi, type ChatThread } from "./care-api.ts";

const copy = care.notAClient;

export function NotAClient(props: {
  readonly conversationId: string;
  readonly marked: boolean;
  readonly onThread: (thread: ChatThread, said: string) => void;
  readonly onRefused: (failure: Failure | null) => void;
}) {
  const { marked } = props;
  const [busy, once] = useOneAtATime();
  const press = () =>
    once(async () => {
      props.onRefused(null);
      const answer = await careApi.notAClient(props.conversationId, !marked);
      if (!answer.ok) {
        props.onRefused({ code: answer.code, fields: answer.fields });
        return;
      }
      const { person, not_a_client: isNow } = answer.body.conversation;
      if (person !== null) markRecent(person.id, isNow === true);
      props.onThread(answer.body, marked ? copy.aLeadAgain : copy.marked);
    });
  return (
    <Button
      icon={ACTION_ICONS.userX}
      variant={marked ? "primary" : "secondary"}
      size="small"
      aria-pressed={marked}
      busy={busy}
      onClick={() => void press()}
    >
      {copy.label}
    </Button>
  );
}
