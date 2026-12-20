// A view's chats on Messages (docs/decisions/0129-the-care-inbox.md), kept current as deep as they are shown.

import { keptBody, useLiveLoad } from "@maneman/ui/useLoad";
import { useCallback } from "react";
import { readDeep, useDepth, useOlder, type Deep } from "../lib/older-pages.ts";
import { careApi, type ChatPage, type Conversation, type ConversationView } from "./care-api.ts";

/** How often the list is read again while it is in view, for new chats and the clients' replies. */
const LIST_EVERY_MS = 20_000;

const chatsOf = (page: ChatPage): readonly Conversation[] => page.conversations;

/** The view's chats, and the next page of them on asking; opened again, as deep as they were left. */
export function useChats(view: ConversationView, search: string, ours: boolean) {
  const key = `conversations ${view} ${search} ${String(ours)}`;
  const depth = useDepth((keptBody(key) as Deep<ChatPage, Conversation> | undefined)?.pages);
  const load = useCallback(
    () => readDeep(depth, (cursor) => careApi.conversations(view, search, ours, cursor), chatsOf),
    [depth, view, search, ours],
  );
  const { loaded, refresh, reread, retry } = useLiveLoad(load, LIST_EVERY_MS, key);
  return { loaded, refresh, retry, ...useOlder(depth, loaded, reread) };
}
