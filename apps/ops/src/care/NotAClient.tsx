// "Not a client", beside Close in a chat's head (docs/decisions/0396-whoever-writes-is-a-lead.md): whoever wrote is a
// supplier or a wrong number, so they are taken off the leads and the chat closes. Pressed again, it all comes back.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Failure } from "@maneman/web-kit/refusal";
import { care } from "../content/care.ts";
import { careApi, type ChatThread } from "./care-api.ts";

const copy = care.notAClient;

export function NotAClient(props: {
  readonly conversationId: string;
  readonly marked: boolean;
  readonly onThread: (thread: ChatThread, said: string) => void;
  readonly onFailure: (failure: Failure | null) => void;
}) {
  const { marked } = props;
  const [busy, once] = useOneAtATime();
  const press = () =>
    once(async () => {
      props.onFailure(null);
      const answer = await careApi.notAClient(props.conversationId, !marked);
      if (answer.ok) props.onThread(answer.body, marked ? copy.aLeadAgain : copy.marked);
      else props.onFailure({ code: answer.code, fields: answer.fields });
    });
  return (
    <Button
      icon={ACTION_ICONS.userX}
      variant={marked ? "primary" : "outline"}
      size="small"
      aria-pressed={marked}
      busy={busy}
      onClick={() => void press()}
    >
      {copy.label}
    </Button>
  );
}
