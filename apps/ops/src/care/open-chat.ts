// Which chat is open on Messages (docs/decisions/0388-every-message-in-the-chat.md): one chosen in the list, the first
// at a desk, or the one a link names, as the banner's, an alert's and a task's do. On a phone it takes the list's place.

import { enterSheet } from "@maneman/ui/sheetHistory";
import { rowId } from "@maneman/ui/target";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useIsPhone } from "../lib/media.ts";
import { careApi, type Conversation } from "./care-api.ts";

type Pane = RefObject<HTMLDivElement | null>;

/** The page, which is what scrolls (../frame/shell.module.css). */
const pageOf = (pane: Pane): HTMLElement | null => pane.current?.closest("main") ?? null;

/**
 * The chat open beside the list, held by itself: a reply that moves it out of the view, as one moves it from waiting on
 * us to waiting on the client, leaves it open until Care close it or open another. On a phone it stands in the list's
 * place: Back, the chat's own or the phone's, returns to the list where it was left, on that chat's row.
 */
export function useOpenChat(pane: Pane, drawn: boolean, readList: () => void) {
  const [opened, setOpened] = useState<Conversation | null>(null);
  const filling = useIsPhone() && drawn && opened !== null;
  const listAt = useRef(0);
  const filledBy = useRef<string | null>(null);
  const open = useCallback(
    (chat: Conversation) => {
      if (filledBy.current === null) listAt.current = pageOf(pane)?.scrollTop ?? 0;
      setOpened(chat);
    },
    [pane],
  );
  const close = useCallback(() => {
    setOpened(null);
  }, []);
  /** The chat open as an action left it, the list read again; one gone back from meanwhile stays closed. */
  const changed = useCallback(
    (chat: Conversation) => {
      setOpened((was) => (was?.id === chat.id ? chat : was));
      readList();
    },
    [readList],
  );
  const filler = filling ? opened.id : null;
  const none = opened === null;
  useLayoutEffect(() => {
    const page = pageOf(pane);
    if (page === null) return undefined;
    if (filler !== null) {
      filledBy.current = filler;
      page.scrollTop = 0;
      pane.current?.querySelector("button")?.focus({ preventScroll: true });
      return enterSheet(close);
    }
    if (filledBy.current !== null && none) {
      page.scrollTop = listAt.current;
      (document.getElementById(rowId("chat", filledBy.current)) ?? page).focus({ preventScroll: true });
    }
    filledBy.current = null;
    return undefined;
  }, [filler, none, pane, close]);
  return { opened, open, close, changed, filling };
}

/**
 * The chat a link names, as "/messages#chat-…", whether it opened the page or was followed on it: opened beside the
 * list once read, whichever view it is in, and brought into view, as one pressed is, once both it and the pane it opens
 * in are drawn, whichever came first.
 */
export function useLinkedChat(open: (conversation: Conversation) => void, pane: Pane, drawn: boolean): void {
  const [linked, setLinked] = useState<string | null>(null);
  useEffect(() => {
    let last: string | undefined;
    const follow = () => {
      const named = /^chat-(.+)$/.exec(window.location.hash.slice(1))?.[1];
      if (named === undefined) return;
      last = named;
      window.history.replaceState(window.history.state, "", window.location.pathname);
      void careApi.conversation(named).then((answer) => {
        if (!answer.ok || last !== named) return;
        open(answer.body.conversation);
        setLinked(answer.body.conversation.id);
      });
    };
    follow();
    window.addEventListener("popstate", follow);
    window.addEventListener("hashchange", follow);
    return () => {
      last = undefined;
      window.removeEventListener("popstate", follow);
      window.removeEventListener("hashchange", follow);
    };
  }, [open]);
  useEffect(() => {
    if (linked === null || !drawn || pane.current === null) return;
    pane.current.scrollIntoView({ block: "nearest" });
    setLinked(null);
  }, [linked, drawn, pane]);
}

/**
 * At a desk, the first chat of the first read opened as though chosen, as the redesign draws it, and held as a chosen
 * one is: a read that puts another first, or a reply that moves it out of the view, leaves it open. A phone lists.
 */
export function useFirstChat(
  conversations: readonly Conversation[] | null,
  { opened, open }: Pick<ReturnType<typeof useOpenChat>, "opened" | "open">,
): void {
  const phone = useIsPhone();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || conversations === null) return;
    done.current = true;
    const first = conversations[0];
    if (!phone && opened === null && first !== undefined) open(first);
  }, [conversations, opened, open, phone]);
}
