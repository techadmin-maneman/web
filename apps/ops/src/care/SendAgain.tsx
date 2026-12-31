// Our newest reply sent again, where it did not go (docs/decisions/0130-replies-from-the-care-inbox.md): once, by a key
// made from the reply itself, whoever presses and in however many windows. The chat is read first: where our newest
// reply is another by now, nothing goes, and the chat shows it.

import { isFocusFree } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { RefusedPress } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { care as copy } from "../content/care.ts";
import { careApi, type ChatThread, type Conversation, type ThreadItem } from "./care-api.ts";
import { errorsOf, saidOf } from "./reply-words.ts";

type Said = Extract<ThreadItem, { kind: "in" | "out" | "note" }>;

/** A reply that may be sent again: when it was sent, and its words. */
interface Failed {
  readonly at: string;
  readonly text: string;
}

const newestReply = (items: readonly ThreadItem[]) => items.findLast((item): item is Said => item.kind === "out");
const isNewest = (at: string, { items }: ChatThread) => newestReply(items)?.at === at;

/**
 * Our newest reply where it may be sent again: refused, in words that are still here. One with a photograph is not, as
 * the picture went with the first try.
 */
export function failedReply(items: readonly ThreadItem[]): Failed | null {
  const newest = newestReply(items);
  if (newest?.delivery !== "failed" || newest.photo !== null) return null;
  const { at, text } = newest;
  return text === null || text === "" ? null : { at, text };
}

export function SendAgain(props: {
  readonly chat: Conversation;
  readonly reply: Failed;
  /** The chat once it went, and what to say of it. */
  readonly onThread: (thread: ChatThread, said: string) => void;
  /** The chat as it was read, where our newest reply is another. */
  readonly onRead: (thread: ChatThread) => void;
}) {
  const { chat, reply } = props;
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const place = useRef<HTMLSpanElement>(null);
  const { id } = chat;
  const { at } = reply;
  useEffect(() => {
    const box = place.current?.closest<HTMLElement>("[role=group]") ?? null;
    return () => {
      // The button goes with the reply it stood on.
      if (isFocusFree()) box?.focus({ preventScroll: true });
    };
  }, []);
  const send = () =>
    once(async () => {
      setFailure(null);
      const read = await careApi.conversation(id);
      if (!read.ok) {
        setFailure(read);
        return;
      }
      if (!isNewest(at, read.body)) {
        props.onRead(read.body);
        return;
      }
      const answer = await careApi.replyAgain(id, reply);
      if (answer.ok) {
        props.onThread(answer.body, saidOf("reply", answer.body));
        return;
      }
      if (answer.code !== "idempotency_key_reused") {
        setFailure(answer);
        return;
      }
      // A colleague sent it again first, so this press sent nothing: the chat shows theirs once it is in.
      const since = await careApi.conversation(id);
      if (since.ok && !isNewest(at, since.body)) props.onRead(since.body);
      else setFailure({ code: "unconfirmed" });
    });
  const errors = errorsOf({ onInstagram: chat.instagram !== null, noContact: chat.no_contact });
  return (
    <span ref={place}>
      <Button
        words
        variant="secondary"
        size="small"
        busy={busy}
        busyLabel={copy.compose.sending}
        onClick={() => void send()}
      >
        {copy.thread.sendAgain}
      </Button>
      <RefusedPress said={failure === null ? null : errorText(errors, failure)} again={() => void send()} />
    </span>
  );
}
