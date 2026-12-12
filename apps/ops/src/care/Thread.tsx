// One chat in the Care inbox (docs/decisions/0129-the-care-inbox.md): its head with why it comes first, how long it has
// waited and Close chat; what was said (./ThreadItems.tsx); and at its foot the reply box, or, for a client who has
// never written, the way to call them (docs/decisions/0388-every-message-in-the-chat.md). Who it is with is beside it
// (./ChatClient.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { clientPath } from "../route.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { Badge } from "@maneman/ui/Badge";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Toast } from "@maneman/ui/Toast";
import { textLinkLook } from "@maneman/ui/TextLink";
import { Note } from "@maneman/ui/Note";
import { typeLook } from "@maneman/ui/type";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, minutesBetween, shortDate, todayInIndia } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { careApi, type ChatThread, type Conversation } from "./care-api.ts";
import { care as copy } from "../content/care.ts";
import { clients } from "../content/clients.ts";
import { today } from "../content/today.ts";
import { useAccess } from "../lib/access.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { CloseChat, Composer } from "./Composer.tsx";
import { ThreadItems } from "./ThreadItems.tsx";
import styles from "./thread.module.css";
import { phoneWords } from "../lib/phone.ts";
import { useSaid } from "../lib/said.ts";

const thread = copy.thread;

/** How often an open chat is read again while it is in view, for the client's next message. */
const THREAD_EVERY_MS = 10_000;

/**
 * Who the chat is with, as the list, its head and the column beside it all name them: one of our technicians, the
 * client, or the number we don't know.
 */
export const whoOf = (conversation: Conversation): string =>
  conversation.technician?.name ?? conversation.person?.name ?? phoneWords(conversation.mobile);

/** Beneath what they wrote: their first name, or the number we don't know. */
const themOf = (conversation: Conversation): string => {
  const named = conversation.technician?.name ?? conversation.person?.name;
  return named === undefined ? thread.client : (named.split(" ")[0] ?? named);
};

/** When our reply is due: "12:31 pm" today, else "21 Sep, 11:42 am", the date and the time each on one line. */
function dueOf(at: string): string {
  const day = indiaDate(at);
  const time = indiaClock(at);
  return keptWhole(day === todayInIndia(apiNow()) ? time : `${shortDate(day)}, ${time}`);
}

/** Beneath the name: how long the chat has waited on us, and when our reply is due, in red once it has passed. */
function StateLine({ conversation }: { conversation: Conversation }) {
  const now = new Date(apiNow()).toISOString();
  const { waiting_since: since, reply_by: due } = conversation;
  const waiting = since === null ? null : thread.waiting(today.waited(minutesBetween(since, now)));
  const late = due !== null && due < now;
  if (waiting === null && due === null) return null;
  return (
    <p className={styles.state}>
      {waiting}
      {waiting !== null && due !== null && "\u00a0· "}
      {due !== null && <span className={late ? styles.late : undefined}>{thread.replyBy(dueOf(due))}</span>}
    </p>
  );
}

/** The chat's head: the way back to the list on a phone, who it is with, where it stands, and Close once it is read. */
function Head(props: {
  readonly conversation: Conversation;
  readonly onBack: (() => void) | undefined;
  readonly close: ReactNode;
}) {
  const { conversation, onBack } = props;
  const who = whoOf(conversation);
  return (
    <header className={styles.head}>
      {onBack !== undefined && (
        <Button icon={ACTION_ICONS.chevronLeft} variant="outline" size="small" onClick={onBack}>
          {copy.chats}
        </Button>
      )}
      <div className={styles.headWords}>
        <h3 className={typeLook("title-4", styles.name)}>
          {/* A client's name opens their page; a technician's or a stranger's is words alone. */}
          {conversation.person !== null && conversation.technician === null ? (
            <OpsLink className={textLinkLook({ tight: true })} to={clientPath(conversation.person.id, "visits")}>
              {who}
            </OpsLink>
          ) : (
            <span>{who}</span>
          )}
          {conversation.priority !== null && (
            <>
              {" "}
              <Badge tone="error">{copy.why[conversation.priority]}</Badge>
            </>
          )}
        </h3>
        <StateLine conversation={conversation} />
      </div>
      {props.close}
    </header>
  );
}

/** At the foot of a chat with a client who has never written: a reply would not reach them, so the way to call. */
function CallInstead({ conversation }: { readonly conversation: Conversation }) {
  const { mobile } = conversation;
  return (
    <div className={styles.never}>
      <Note>{thread.notWritten}</Note>
      <ButtonLink icon={ACTION_ICONS.phone} variant="outline" size="small" href={`tel:${mobile}`}>
        {clients.callLabel(whoOf(conversation), phoneWords(mobile))}
      </ButtonLink>
    </div>
  );
}

export function Thread({
  conversation,
  onChanged,
  onBack,
}: {
  conversation: Conversation;
  /** The chat became a client's: the list is read again. */
  onChanged: () => void;
  /** Where the chat stands in the list's place, on a phone: the way back to it. */
  onBack?: (() => void) | undefined;
}) {
  const load = useCallback(() => careApi.conversation(conversation.id), [conversation.id]);
  const { loaded, refresh, retry } = useLiveLoad(load, THREAD_EVERY_MS);
  /** The chat as Care's last reply, note or close left it, until the chat is next read. */
  const [changed, setChanged] = useState<ChatThread | null>(null);
  useEffect(() => {
    setChanged(null);
  }, [loaded]);
  const [said, say] = useSaid();
  const mayAct = useAccess().mayCall("POST /api/conversations/{id}/replies");
  const who = whoOf(conversation);
  const label = thread.title(who);
  if (loaded.state !== "loaded")
    return (
      <section className={styles.chat} aria-label={label}>
        <Head conversation={conversation} onBack={onBack} close={mayAct && <span className={styles.closeRoom} />} />
        {loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      </section>
    );
  const {
    conversation: asItStands,
    items,
    close_reason: closeReason,
    piece_report: pieceReport,
  } = changed ?? loaded.value;
  const applied = (next: ChatThread, words: string) => {
    setChanged(next);
    say(words);
    // Read again at once, so a read begun before the change cannot put the chat back as it was.
    refresh();
    onChanged();
  };
  return (
    <section className={styles.chat} aria-label={label}>
      <Head
        conversation={asItStands}
        onBack={onBack}
        close={
          mayAct && (
            <CloseChat
              conversationId={conversation.id}
              suggested={closeReason}
              pieceOf={pieceReport === null ? null : (conversation.person?.id ?? null)}
              onThread={applied}
            />
          )
        }
      />
      {items.length === 0 ? (
        <div className={styles.none}>
          <Note>{thread.empty}</Note>
        </div>
      ) : (
        <ThreadItems items={items} them={themOf(conversation)} label={label} />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {mayAct && asItStands.never_wrote && <CallInstead conversation={asItStands} />}
      {mayAct && !asItStands.never_wrote && (
        <Composer
          conversationId={conversation.id}
          client={{ name: conversation.person?.name ?? null, personId: conversation.person?.id ?? null }}
          onThread={applied}
        />
      )}
    </section>
  );
}
