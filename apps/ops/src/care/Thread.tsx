// One chat in the Care inbox (docs/decisions/0129-the-care-inbox.md): its head with why it comes first, how long it has
// waited, Not a client and Close chat; what was said (./ThreadItems.tsx); and at its foot the reply box, or, for a client who has
// never written, the way to call them (docs/decisions/0388-every-message-in-the-chat.md). Who it is with is beside it
// (./ChatClient.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { personPath } from "../route.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { focusIfLost } from "@maneman/ui/arrival";
import { Badge } from "@maneman/ui/Badge";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Toast } from "@maneman/ui/Toast";
import { textLinkLook } from "@maneman/ui/TextLink";
import { Note } from "@maneman/ui/Note";
import { typeLook } from "@maneman/ui/type";
import { dataChanged, useLiveLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { clockOf, indiaDate, minutesBetween, todayInIndia } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { careApi, type ChatThread, type Conversation } from "./care-api.ts";
import { care as copy } from "../content/care.ts";
import { clients } from "../content/clients.ts";
import { ASKED_NOT } from "../content/common.ts";
import { today } from "../content/today.ts";
import { useAccess } from "../lib/access.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { RefusedPress } from "@maneman/ui/Refusal";
import { errorText } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { hasNumber } from "@rules/lib/has-number.ts";
import { hasName } from "@rules/lib/person-name.ts";
import { firstNameOf } from "@rules/lib/names.ts";
import { CloseChat, Composer } from "./Composer.tsx";
import { NotAClient, type NotMarked } from "./NotAClient.tsx";
import { accountOf, nameIn } from "../lib/chat-called.ts";
import { InstagramMark } from "./chat-names.tsx";
import { SecondNumber } from "./SecondNumber.tsx";
import { ThreadItems } from "./ThreadItems.tsx";
import styles from "./thread.module.css";
import { phoneWords } from "../lib/phone.ts";
import { useSaid } from "../lib/said.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

const thread = copy.thread;

/** How often an open chat is read again while it is in view, for the client's next message. */
const THREAD_EVERY_MS = 10_000;

/**
 * Who the chat is with, as the list, its head and the column beside it all name them: one of our technicians, the
 * client, or, for one with no name, their number.
 */
export const whoOf = (conversation: Conversation): string => conversation.technician?.name ?? nameIn(conversation);

/** Whether a reply can reach them where they wrote: on their number, or on Instagram. */
const isReachable = ({ mobile, instagram }: Conversation): boolean => hasNumber(mobile) || instagram !== null;

/** Beneath what they wrote: their first name, or Client for one with none. */
const themOf = (conversation: Conversation): string => {
  const named = conversation.technician?.name ?? conversation.person?.name ?? "";
  if (hasName(named)) return firstNameOf(named);
  return conversation.instagram === null ? thread.client : accountOf(conversation.instagram);
};

/** When our reply is due: "12:31 pm" today, else "21 Sep, 11:42 am", the date and the time each on one line. */
function dueOf(at: string): string {
  const day = indiaDate(at);
  const time = clockOf(at);
  return keptWhole(day === todayInIndia(apiNow()) ? time : `${plainDay(day)}, ${time}`);
}

/** Beneath the name: how long the chat has waited on us, and when our reply is due, in red once it has passed. */
function StateLine({ conversation }: { conversation: Conversation }) {
  const now = new Date(apiNow()).toISOString();
  const { waiting_since: since, reply_by: due } = conversation;
  const waiting = since === null ? null : thread.waiting(today.waited(minutesBetween(since, now)));
  const late = due !== null && due < now;
  if (waiting === null && due === null) return null;
  return (
    <p className={typeLook("secondary", styles.state)}>
      {waiting}
      {waiting !== null && due !== null && "\u00a0· "}
      {due !== null && (
        <span className={late ? `${styles.due} ${styles.late}` : styles.due}>{thread.replyBy(dueOf(due))}</span>
      )}
    </p>
  );
}

/** The chat's head: the way back to the list on a phone, who it is with, where it stands, and what may be done with it. */
function Head(props: {
  readonly conversation: Conversation;
  /** The name's own ID, for the keyboard to go to. */
  readonly nameId: string;
  readonly onBack: (() => void) | undefined;
  readonly actions: ReactNode;
}) {
  const { conversation, onBack } = props;
  const who = whoOf(conversation);
  return (
    <header className={styles.head}>
      {onBack !== undefined && (
        <Button icon={VERBS.previous} variant="secondary" size="small" onClick={onBack}>
          {copy.chats}
        </Button>
      )}
      <div className={styles.headWords}>
        <h3 className={typeLook("card", styles.name)} id={props.nameId}>
          <span className={conversation.instagram === null ? undefined : styles.marked}>
            {/* A client's name opens their page; a technician's, or a number nobody is known by, is words alone. */}
            {conversation.person !== null && conversation.technician === null ? (
              <OpsLink className={textLinkLook({ tight: true })} to={personPath(conversation.person.id)}>
                {who}
              </OpsLink>
            ) : (
              <span>{who}</span>
            )}
            <InstagramMark chat={conversation} />
          </span>
          <SecondNumber chat={conversation} />
          {conversation.priority !== null && (
            <>
              {" "}
              <Badge tone={STATE_TONES.chat.first}>{copy.why[conversation.priority]}</Badge>
            </>
          )}
          {conversation.not_a_client === true && (
            <>
              {" "}
              <Badge>{copy.notAClient.label}</Badge>
            </>
          )}
        </h3>
        <StateLine conversation={conversation} />
      </div>
      {props.actions}
    </header>
  );
}

/**
 * Once Not a client is offered no more, as they book, the keyboard goes from where its button was to the name beside it.
 */
function useNameOnceGone(nameId: string, isOffered: boolean): void {
  const was = useRef(isOffered);
  useEffect(() => {
    if (was.current && !isOffered) focusIfLost(document.getElementById(nameId));
    was.current = isOffered;
  }, [nameId, isOffered]);
}

/**
 * The chat's head with what Care may do with it, each in its own room until the chat is read, so the words beside them
 * stay where they are as they come; why Not a client was refused is said at the window's foot. One head from loading to
 * read, so Back keeps the keyboard.
 */
function ActingHead(props: {
  /** The chat as the list has it, until it is read. */
  readonly listed: Conversation;
  readonly chat: ChatThread | null;
  readonly onBack: (() => void) | undefined;
  readonly mayAct: boolean;
  readonly refused: NotMarked | null;
  readonly onRefused: (refused: NotMarked | null) => void;
  readonly onThread: (thread: ChatThread, said: string) => void;
}) {
  const { chat, refused, onThread } = props;
  const conversation = chat?.conversation ?? props.listed;
  const { id, not_a_client: marked } = conversation;
  const nameId = useId();
  const mayMark = marked !== null && hasNumber(conversation.mobile);
  // A chat that let its number go is closed for good.
  const mayClose = isReachable(conversation) || conversation.state !== "closed";
  useNameOnceGone(nameId, mayMark);
  const room = <span className={styles.actionRoom} />;
  const actions = (
    <>
      {mayMark &&
        (chat === null ? (
          room
        ) : (
          <NotAClient conversationId={id} marked={marked} onThread={onThread} onRefused={props.onRefused} />
        ))}
      {mayClose &&
        (chat === null ? (
          room
        ) : (
          <CloseChat
            conversationId={id}
            suggested={chat.close_reason}
            pieceOf={chat.piece_report === null ? null : (conversation.person?.id ?? null)}
            onThread={onThread}
          />
        ))}
    </>
  );
  return (
    <>
      <Head conversation={conversation} nameId={nameId} onBack={props.onBack} actions={props.mayAct && actions} />
      {refused !== null && (
        <RefusedPress
          row={whoOf(conversation)}
          said={errorText(copy.notAClient.errors, refused)}
          again={refused.fields?.includes("not_a_client") ? undefined : refused.again}
        />
      )}
    </>
  );
}

/**
 * At the foot of a chat a reply would not reach anyone in: with a client who has never written, the way to call, or that
 * they asked us not to contact them; in one whose number is theirs no more, that alone.
 */
function CallInstead({ conversation }: { readonly conversation: Conversation }) {
  const { mobile, no_contact: never } = conversation;
  const reachable = hasNumber(mobile);
  const why = never ? ASKED_NOT : thread.notWritten;
  return (
    <div className={styles.never}>
      <Note>{reachable ? why : thread.unreachable}</Note>
      {reachable && !never && (
        <ButtonLink icon={VERBS.call} variant="secondary" size="small" href={`tel:${mobile}`}>
          {clients.callLabel(whoOf(conversation), phoneWords(mobile))}
        </ButtonLink>
      )}
    </div>
  );
}

/** What the head says of whom a chat is with: who they are by now, and whether they are marked not a client. */
const headOf = ({ person, not_a_client }: Conversation) => JSON.stringify([person?.id, person?.name, not_a_client]);

/**
 * Tells the page when a read finds its head changed: the mark, by a colleague, by a booking or by a press that never
 * answered; or the person, erased or named since. So the list and the column beside say what the head does. A press
 * here keeps the head it left in what this gives, as the page hears of that press anyway.
 */
function useHeadChanged(
  chat: Conversation | null,
  listed: Conversation,
  onChanged: ((chat: Conversation) => void) | undefined,
) {
  const known = useRef(headOf(listed));
  useEffect(() => {
    if (chat === null || headOf(chat) === known.current) return;
    known.current = headOf(chat);
    onChanged?.(chat);
    dataChanged();
  }, [chat, onChanged]);
  return known;
}

export function Thread({
  conversation,
  onChanged,
  onBack,
}: {
  conversation: Conversation;
  /** The chat as Care's reply, note or other action left it, for the list beside it. */
  onChanged?: (conversation: Conversation) => void;
  /** Where the chat stands in the list's place, on a phone: the way back to it. */
  onBack?: (() => void) | undefined;
}) {
  const load = useCallback(() => careApi.conversation(conversation.id), [conversation.id]);
  const { loaded, refresh, retry, answered } = useLiveLoad(load, THREAD_EVERY_MS);
  const chat = loaded.state === "loaded" ? loaded.value : null;
  const known = useHeadChanged(chat?.conversation ?? null, conversation, onChanged);
  const [said, say] = useSaid();
  const [refused, setRefused] = useState<NotMarked | null>(null);
  const mayAct = useAccess().mayCall("POST /api/conversations/{id}/replies");
  // Named as the chat stands once it is read: they may have been erased, or named, since it was listed.
  const who = whoOf(chat?.conversation ?? conversation);
  const label = thread.title(who);
  const applied = (next: ChatThread, words: string) => {
    known.current = headOf(next.conversation);
    answered(next);
    setRefused(null);
    say(words);
    onChanged?.(next.conversation);
  };
  const head = (
    <ActingHead
      listed={conversation}
      chat={chat}
      onBack={onBack}
      mayAct={mayAct}
      refused={refused}
      onRefused={(why) => {
        setRefused(why);
        // The chat is read again as it stands, they have booked since, say, and keeps what it shows with no signal.
        if (why !== null) refresh();
      }}
      onThread={applied}
    />
  );
  if (loaded.state !== "loaded" || chat === null)
    return (
      <section className={styles.chat} aria-label={label}>
        {head}
        {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
      </section>
    );
  const { conversation: asItStands, items } = chat;
  const answerable = !asItStands.never_wrote && isReachable(asItStands);
  return (
    <section className={styles.chat} aria-label={label}>
      {head}
      {items.length === 0 ? (
        <div className={styles.none}>
          <Note>{thread.empty}</Note>
        </div>
      ) : (
        <ThreadItems
          chat={asItStands}
          items={items}
          them={themOf(asItStands)}
          label={label}
          again={mayAct && answerable ? { onThread: applied, onRead: answered } : null}
        />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {mayAct && !answerable && <CallInstead conversation={asItStands} />}
      {mayAct && answerable && (
        <Composer
          chat={chat}
          onFound={say}
          client={{ name: asItStands.person?.name ?? null, personId: asItStands.person?.id ?? null }}
          onInstagram={asItStands.instagram !== null}
          noContact={asItStands.no_contact}
          onThread={applied}
        />
      )}
    </section>
  );
}
