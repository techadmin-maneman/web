// A client's chats with Care on their own page: the Messages tab's thread, and their Care person in the page's head. Both
// read the inbox, so a person without it sees neither.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Stack } from "@maneman/ui/Layout";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { clockOf, indiaDate } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import { hasNumber } from "@rules/lib/has-number.ts";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { care as copy } from "../content/care.ts";
import { OfALead, useAccess } from "../lib/access.ts";
import { phoneWords } from "../lib/phone.ts";
import { careApi, type Conversation } from "./care-api.ts";
import { accountOf } from "../lib/chat-called.ts";
import { Thread } from "./Thread.tsx";

const NO_CHATS: readonly Conversation[] = [];

/** Whether they can still be answered there: on a number of theirs, or on Instagram. */
const isAnswered = ({ mobile, instagram }: Conversation): boolean => hasNumber(mobile) || instagram !== null;

/** Those that can be answered before that of a number taken off them, and each the last written in first. */
const byUse = (a: Conversation, b: Conversation): number => {
  if (isAnswered(a) !== isAnswered(b)) return isAnswered(a) ? -1 : 1;
  return b.last_message_at.localeCompare(a.last_message_at);
};

/** Each chat by its number, or its Instagram account; one that has neither left, by the day it was last written in, and the time where two share it. */
function labelsOf(chats: readonly Conversation[]): (readonly [string, string])[] {
  const dayOf = (chat: Conversation) => plainDay(indiaDate(chat.last_message_at));
  return chats.map((chat) => {
    if (chat.instagram === "") return [chat.id, accountOf(chat.instagram)];
    if (chat.instagram !== null) return [chat.id, dotted(copy.instagram.mark, chat.instagram)];
    const number = phoneWords(chat.mobile);
    if (hasNumber(chat.mobile)) return [chat.id, number];
    const day = dayOf(chat);
    const shared = chats.some((each) => each !== chat && !isAnswered(each) && dayOf(each) === day);
    return [chat.id, dotted(number, shared ? `${day}, ${clockOf(chat.last_message_at)}` : day)];
  });
}

/** The client's chats; none where the inbox is not to be read, which is then not asked. */
function useChats(clientId: string, read = true) {
  const load = useCallback(async () => {
    if (!read) return { ok: true as const, body: NO_CHATS };
    const answer = await careApi.chatsOf(clientId);
    if (!answer.ok) return answer;
    return { ok: true as const, body: [...answer.body.conversations].sort(byUse) };
  }, [clientId, read]);
  return useLoad(load);
}

/** Their chats, one for each number: the first is shown, and then the one chosen, whatever is written since. */
function Chats({ chats, first }: { readonly chats: readonly Conversation[]; readonly first: Conversation }) {
  const [chosen, setChosen] = useState(first.id);
  const shown = chats.find((chat) => chat.id === chosen) ?? first;
  const thread = (
    <OfALead value={shown.lead}>
      <Thread key={shown.id} conversation={shown} />
    </OfALead>
  );
  if (chats.length === 1) return thread;
  return (
    <Stack>
      <Toolbar label={copy.clientChat.numbers}>
        <Segmented label={copy.clientChat.numbers} options={labelsOf(chats)} value={shown.id} onChange={setChosen} />
      </Toolbar>
      {thread}
    </Stack>
  );
}

interface Props {
  readonly clientId: string;
  readonly none: ReactNode;
}

function Chat({ none, clientId }: Props) {
  const [loaded, retry] = useChats(clientId);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const [first] = loaded.value;
  if (first === undefined) return <EmptyState look="next" line={copy.clientChat.none} action={none} />;
  return <Chats chats={loaded.value} first={first} />;
}

/** The Messages tab: their chat, one for each number they have written from, or that there is none and how to start one. */
export function ClientChat(props: Props) {
  const mayRead = useAccess().mayCall("GET /api/conversations");
  return mayRead ? <Chat {...props} /> : <EmptyState look="next" line={copy.clientChat.none} action={props.none} />;
}

/**
 * Who answers the client, for the page's head: their Care person, or, of a lead Growth have, its owner; null until read,
 * where the person may not read the inbox, and where the client has nobody yet.
 */
export function useCarePerson(clientId: string): { readonly name: string; readonly isOwner: boolean } | null {
  const mayRead = useAccess().mayCall("GET /api/conversations");
  const [loaded] = useChats(clientId, mayRead);
  const first = mayRead && loaded.state === "loaded" ? loaded.value[0] : undefined;
  const name = first === undefined ? null : (first.care_name ?? first.care_person);
  const isOwner = first?.lead === true;
  return useMemo(() => (name === null ? null : { name, isOwner }), [name, isOwner]);
}
