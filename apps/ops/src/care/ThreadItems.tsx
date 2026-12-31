// What was said in a chat, a day at a time (docs/decisions/0388-every-message-in-the-chat.md): what the client wrote
// and the buttons they pressed at the left; at the right our replies, and our automatic messages in full, with their
// buttons and how far each got, and the photographs either sent (./ChatPhoto.tsx); notes for the team, and the calls they made to us, across. Opened at the newest, and kept there as more comes.

import { Bubble } from "@maneman/ui/Bubble";
import { apiNow } from "@maneman/web-kit/clock";
import { clockOf, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { dotted, dottedWhole, keptWhole, messageWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import { Fragment, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { isSeveralPhotos } from "@rules/policy/chat-photos.ts";
import { IN_INSTAGRAM } from "@rules/policy/instagram.ts";
import { care as copy } from "../content/care.ts";
import { messageKindName } from "../lib/message-kind.ts";
import { CalledUs } from "./CalledUs.tsx";
import type { Conversation, ThreadItem } from "./care-api.ts";
import { ChatPhoto } from "./ChatPhoto.tsx";
import { failedReply, SendAgain } from "./SendAgain.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./thread.module.css";

const { thread } = copy;

type Auto = Extract<ThreadItem, { kind: "auto" }>;
type Said = Extract<ThreadItem, { kind: "in" | "out" | "note" }>;

const timeOf = (item: ThreadItem): string => keptWhole(clockOf(item.at));

/** How far a message of ours got, as WhatsApp reported it. */
const reached = (item: Pick<Auto, "delivered_at" | "read_at">) => [
  item.delivered_at === null ? null : thread.delivered,
  item.read_at === null ? null : thread.read,
];

/** One of our automatic messages, as it went; by its name alone where its words were never kept. */
const Automatic = ({ item }: { readonly item: Auto }) => (
  <Bubble
    kind="automatic"
    buttons={item.buttons}
    when={
      <>
        {dotted(
          thread.automatic,
          messageKindName(item.message),
          dottedWhole(timeOf(item), item.state === "queued" ? thread.queued : null, ...reached(item)),
        )}
        {/* Taken by the provider, then refused by WhatsApp (docs/decisions/0276-a-message-whatsapp-refuses.md). */}
        {item.state === "failed" && (
          <>
            {"\u00a0·\u00a0"}
            <span className={styles.failed}>{thread.notDelivered}</span>
          </>
        )}
      </>
    }
  >
    {item.text === null ? null : messageWhole(item.text)}
  </Bubble>
);

/** The words beneath a photograph; nothing for one with none. */
const Caption = ({ words }: { readonly words: string | null }) =>
  words !== "" && <span className={styles.caption}>{words ?? thread.erased}</span>;

/** Those who are no member of staff: our automatic answer, and whoever answered in Instagram's own app. */
const AUTHORS: Readonly<Record<string, string>> = {
  auto: thread.automatic,
  [IN_INSTAGRAM]: copy.instagram.answeredThere,
};

/** Beside a photograph's time: that it has not come, or that the others sent with it are on Instagram. */
function photoNote({ photo, text }: Said, { instagram }: Conversation): string | null {
  if (photo === null) return null;
  if (photo.state !== "kept") return thread.photo[photo.state];
  return instagram !== null && isSeveralPhotos(text ?? "") ? thread.photo.others : null;
}

/** Why a reply of ours did not go, or that it may not have; null for one that went, and for theirs. */
function whyNot(item: Said): string | null {
  if (item.kind !== "out") return null;
  if (item.delivery === "unconfirmed") return thread.unconfirmed;
  if (item.delivery !== "failed") return null;
  return item.refusal === null ? thread.notSent : thread.refused(item.refusal.code);
}

/** What someone wrote: the client, or the member of staff whose reply it was. */
function Message(props: {
  readonly item: Said;
  readonly them: string;
  readonly chat: Conversation;
  readonly again: ReactNode;
}) {
  const { item, them, chat } = props;
  const from = AUTHORS[item.author] ?? item.author;
  const { photo } = item;
  const shown = photo?.state === "kept" ? photo : null;
  return (
    <Bubble
      kind={item.kind === "in" ? "theirs" : "ours"}
      when={dotted(
        item.kind === "in" ? them : from,
        dottedWhole(timeOf(item), ...(item.kind === "out" ? reached(item) : []), photoNote(item, chat)),
      )}
      failed={whyNot(item)}
      action={props.again}
    >
      {shown !== null && <ChatPhoto key={shown.id} chat={chat.id} photo={shown} />}
      {shown === null ? (item.text ?? thread.erased) : <Caption words={item.text} />}
    </Bubble>
  );
}

function Item(props: {
  readonly item: ThreadItem;
  readonly them: string;
  readonly chat: Conversation;
  /** The way to send it again, on our newest reply where it did not go. */
  readonly again: ReactNode;
}) {
  const { item, them, chat } = props;
  if (item.kind === "auto") return <Automatic item={item} />;
  if (item.kind === "call_to_us") return <CalledUs call={item} person={chat.person} />;
  if (item.kind === "press")
    return (
      <Bubble kind="theirs" when={dotted(them, thread.button, timeOf(item))}>
        {item.text ?? thread.erased}
      </Bubble>
    );
  if (item.kind === "note")
    return (
      <Bubble kind="note" when={dotted(thread.note, item.author, timeOf(item))}>
        {item.text === null ? thread.erased : keptWhole(item.text)}
      </Bubble>
    );
  return <Message item={item} them={them} chat={chat} again={props.again} />;
}

/** What tells an item from another of its kind at the same moment. */
function wordsOf(item: ThreadItem): string {
  if (item.kind === "auto") return item.message;
  if (item.kind === "call_to_us") return item.id;
  return item.kind === "press" ? item.button : (item.text ?? "");
}

const keyOf = (item: ThreadItem): string => `${item.kind}-${item.at}-${wordsOf(item)}`;

/** A day's name over what was said on it: "Today", "Sat 12 Dec", and one of another year with its year. */
function dayWords(day: string): string {
  const now = apiNow();
  if (day === todayInIndia(now)) return thread.today;
  return keptWhole(plainDay(day));
}

/** The items by the India day each was said on, in order. */
function byDay(items: readonly ThreadItem[]): (readonly [string, readonly ThreadItem[]])[] {
  const days = new Map<string, ThreadItem[]>();
  for (const item of items) {
    const day = indiaDate(item.at);
    const said = days.get(day);
    if (said === undefined) days.set(day, [item]);
    else said.push(item);
  }
  return [...days];
}

/** How near its foot a chat counts as read to the newest, so the next message is brought into view. */
const NEAR_FOOT_PX = 48;

/**
 * Keeps the chat at its newest: as it opens, as one of us writes, as more is said while it is read there, and as its
 * box changes height, the quick replies come in beneath it; read back, it stays put.
 */
function useNewest(items: readonly ThreadItem[]) {
  const box = useRef<HTMLDivElement>(null);
  const atFoot = useRef(true);
  const last = items.at(-1);
  const newest = last === undefined ? "" : keyOf(last);
  const ours = last?.kind === "out" || last?.kind === "note";
  const toFoot = () => {
    if (box.current !== null && atFoot.current) box.current.scrollTop = box.current.scrollHeight;
  };
  useLayoutEffect(() => {
    if (ours) atFoot.current = true;
    toFoot();
  }, [newest, ours]);
  useEffect(() => {
    if (box.current === null || typeof ResizeObserver === "undefined") return undefined;
    const sized = new ResizeObserver(toFoot);
    sized.observe(box.current);
    return () => {
      sized.disconnect();
    };
  }, []);
  const onScroll = () => {
    const at = box.current;
    if (at !== null) atFoot.current = at.scrollHeight - at.scrollTop - at.clientHeight < NEAR_FOOT_PX;
  };
  return { box, onScroll };
}

export function ThreadItems(props: {
  readonly chat: Conversation;
  readonly items: readonly ThreadItem[];
  /** Beneath what the client wrote: their first name. */
  readonly them: string;
  /** The box's name, read out. */
  readonly label: string;
  /** What hears of a reply sent again, where one could be written here now; null where none could. */
  readonly again: Pick<Parameters<typeof SendAgain>[0], "onThread" | "onRead"> | null;
}) {
  const { chat, items, again } = props;
  const failed = again === null ? null : failedReply(items);
  const { box, onScroll } = useNewest(items);
  return (
    <div
      ref={box}
      className={styles.scroll}
      // A box the keyboard must reach to scroll the chat (WCAG 2.1.1), as a table's is: most chats hold no control.
      // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex
      tabIndex={0}
      role="group"
      aria-label={props.label}
      onScroll={onScroll}
    >
      <ol className={styles.items}>
        {byDay(items).map(([day, said]) => (
          <Fragment key={day}>
            <li className={typeLook("secondary", styles.day)}>{dayWords(day)}</li>
            {said.map((item) => (
              <Item
                key={keyOf(item)}
                item={item}
                them={props.them}
                chat={chat}
                again={
                  again !== null &&
                  failed !== null &&
                  item.kind === "out" &&
                  item.at === failed.at && <SendAgain chat={chat} reply={failed} {...again} />
                }
              />
            ))}
          </Fragment>
        ))}
      </ol>
    </div>
  );
}
