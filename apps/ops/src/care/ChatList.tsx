// The chats of a view, a row each (docs/decisions/0388-every-message-in-the-chat.md): who, what was last said, and how
// long it has waited on us. The priority ones come first, each with why beside the name, apart from the others.

import { Badge } from "@maneman/ui/Badge";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { SectionHead } from "@maneman/ui/SectionHead";
import type { RuleTone } from "@maneman/ui/Table";
import { rowId } from "@maneman/ui/target";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, minutesBetween } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { care as copy } from "../content/care.ts";
import { today } from "../content/today.ts";
import { markOf } from "../lib/called.ts";
import { messageKindName } from "../lib/message-kind.ts";
import type { Conversation } from "./care-api.ts";
import { isByAccount, nameIn } from "../lib/chat-called.ts";
import { InstagramMark } from "./chat-names.tsx";
import { isOnTheirOwn, SecondNumber } from "./SecondNumber.tsx";
import styles from "./messages-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

/** Who the chat is with, as the list names them: the client, one of our technicians, or, with no name, the number. */
const nameOf = (conversation: Conversation): string =>
  conversation.technician === null ? nameIn(conversation) : copy.technicianName(conversation.technician.name);

/** What was last said; where only we have written and the words were never kept, the message's name. */
function lineOf({ last_line: line, last_message: kind }: Conversation): string {
  return line ?? (kind === null ? copy.noLine : messageKindName(kind));
}

/** How long the chat has waited on us, "38 min"; one not waiting on us, the day it last moved. */
function endOf(conversation: Conversation, now: string): string {
  if (conversation.waiting_since === null) return plainDay(indiaDate(conversation.last_message_at));
  return today.waited(minutesBetween(conversation.waiting_since, now));
}

/** Past the time our reply was due, in the error's red; waiting on us, in amber; else no rule. */
function ruleOf(conversation: Conversation, now: string): RuleTone | undefined {
  if (conversation.reply_by !== null && conversation.reply_by < now) return "error";
  return conversation.waiting_since === null ? undefined : "attention";
}

interface RowProps {
  readonly conversation: Conversation;
  readonly open: boolean;
  readonly onOpen: (conversation: Conversation) => void;
}

function ChatRow({ conversation, open, onOpen }: RowProps) {
  const now = new Date(apiNow()).toISOString();
  const name = nameOf(conversation);
  const rule = ruleOf(conversation, now);
  const { priority } = conversation;
  return (
    <ListRow
      id={rowId("chat", conversation.id)}
      mark={<Initials name={isByAccount(conversation) ? "" : markOf(name)} small />}
      title={
        priority === null && isOnTheirOwn(conversation) && conversation.instagram === null ? (
          name
        ) : (
          <span className={styles.named}>
            {conversation.instagram === null ? (
              <span>{name}</span>
            ) : (
              <span className={styles.marked}>
                <span>{name}</span>
                <InstagramMark chat={conversation} />
              </span>
            )}
            <SecondNumber chat={conversation} />{" "}
            {priority !== null && <Badge tone={STATE_TONES.chat.first}>{copy.why[priority]}</Badge>}
          </span>
        )
      }
      meta={<span className={styles.said}>{lineOf(conversation)}</span>}
      end={endOf(conversation, now)}
      endTone={rule === "error" ? STATE_TONES.due.overdue : "muted"}
      rule={rule}
      current={open}
      onClick={() => {
        onOpen(conversation);
      }}
    />
  );
}

export function ChatList(props: {
  readonly conversations: readonly Conversation[];
  /** The chat open beside the list. */
  readonly openId: string | null;
  /** Whether the view holds more than is shown: the others are then not counted. */
  readonly more: boolean;
  readonly onOpen: (conversation: Conversation) => void;
}) {
  const { conversations, openId, more, onOpen } = props;
  const priority = conversations.filter((each) => each.priority !== null);
  const others = conversations.filter((each) => each.priority === null);
  const rows = (part: readonly Conversation[], label: string) => (
    <ListRows label={label} inPanel tint>
      {part.map((each) => (
        <ChatRow key={each.id} conversation={each} open={each.id === openId} onOpen={onOpen} />
      ))}
    </ListRows>
  );
  if (priority.length === 0 || others.length === 0) return rows(conversations, copy.chats);
  return (
    <>
      <div className={styles.part}>
        <SectionHead size="group" level={3} title={copy.part(copy.parts.priority, priority.length)} />
        {rows(priority, copy.parts.priority)}
      </div>
      <div className={styles.part}>
        <SectionHead
          size="group"
          level={3}
          title={more ? copy.parts.others : copy.part(copy.parts.others, others.length)}
        />
        {rows(others, copy.parts.others)}
      </div>
    </>
  );
}
