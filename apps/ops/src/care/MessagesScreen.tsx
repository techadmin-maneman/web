// Customer Care · Messages (docs/decisions/0129-the-care-inbox.md): the chats on our WhatsApp number, a view at a
// time, the priority ones and then the longest-waiting first, as a list beside the chat open and who it is with.
// The list and the chat read themselves again while in view, and a chat new to the list is said as it comes.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Checkbox } from "@maneman/ui/Field";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { Toast } from "@maneman/ui/Toast";
import { valueOfLoad } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Conversation, ConversationCounts, ConversationView } from "./care-api.ts";
import { OfALead } from "../lib/access.ts";
import { care as copy } from "../content/care.ts";
import { ChatClient } from "./ChatClient.tsx";
import { ChatList } from "./ChatList.tsx";
import { useChats } from "./chats.ts";
import { useFirstChat, useLinkedChat, useOpenChat } from "./open-chat.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { CareTeam } from "./CareTeam.tsx";
import { QuickRepliesPanel } from "./QuickReplies.tsx";
import { RemediesPanel } from "./Remedies.tsx";
import { Thread, whoOf } from "./Thread.tsx";
import form from "@maneman/ui/forms.module.css";
import styles from "./messages-screen.module.css";
import { SearchInput } from "@maneman/ui/SearchInput";

const VIEWS: readonly ConversationView[] = ["open", "mine", "waiting", "closed", "all"];

/** How many the chips count, once the list is read: waiting on us, the person's own, and waiting on the client. */
type Counts = ConversationCounts | null;

/** The views, a chip each, every one in sight; the open ones with how many they hold. */
function ViewChoice(props: { view: ConversationView; onView: (view: ConversationView) => void; counts: Counts }) {
  const { view, onView, counts } = props;
  return (
    <ToggleGroup className={styles.views} label={copy.show}>
      {VIEWS.map((each) => (
        <ToggleButton
          key={each}
          pressed={view === each}
          count={each === "closed" || each === "all" ? undefined : counts?.[each]}
          onClick={() => {
            onView(each);
          }}
        >
          {copy.views[each]}
        </ToggleButton>
      ))}
    </ToggleGroup>
  );
}

/** A pause in typing long enough to search, so the list is asked once a word is down. */
const SEARCH_AFTER_MS = 300;

/** A chat found by the client's name or number, in the view shown, as it is typed. */
function Search({ search, onSearch }: { search: string; onSearch: (search: string) => void }) {
  const [typed, setTyped] = useState(search);
  useEffect(() => {
    if (typed.trim() === search) return;
    const wait = setTimeout(() => {
      onSearch(typed.trim());
    }, SEARCH_AFTER_MS);
    return () => {
      clearTimeout(wait);
    };
  }, [typed, search, onSearch]);
  return (
    <form
      className={styles.search}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(typed.trim());
      }}
    >
      <SearchInput label={copy.search} value={typed} maxLength={80} onChange={setTyped} />
      {search !== "" && (
        <Button
          icon={VERBS.close}
          variant="secondary"
          size="small"
          onClick={() => {
            setTyped("");
            onSearch("");
          }}
        >
          {copy.clear}
        </Button>
      )}
    </form>
  );
}

/**
 * Says a chat the list had not shown before has come in, once the list has been read at least once; not a client we
 * have only written to, whose chat is there for our own messages, nor one `changed` here, which that may put back.
 */
function useNewChats(conversations: readonly Conversation[] | null, openId: string | null) {
  const seen = useRef<ReadonlySet<string> | null>(null);
  const putBack = useRef(new Set<string>());
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (conversations === null) return;
    const written = conversations.filter((each) => !each.never_wrote);
    const before = seen.current;
    seen.current = new Set(written.map((each) => each.id));
    const isNews = ({ id }: Conversation) => before?.has(id) === false && id !== openId && !putBack.current.has(id);
    const arrived = written.find(isNews);
    if (arrived !== undefined) setSaid(copy.newChat(whoOf(arrived)));
    for (const { id } of written) putBack.current.delete(id);
  }, [conversations, openId]);
  const changed = useCallback(({ id, state }: Conversation) => {
    if (state === "open") putBack.current.add(id);
  }, []);
  return { said, changed };
}

/** Beneath the list while the view has older chats: how many it shows, and the next page of them. */
function More({ shown, loading, onMore }: { shown: number; loading: boolean; onMore: () => void }) {
  return (
    <div className={styles.more}>
      <Note>{copy.latest(shown)}</Note>
      <Button
        icon={VERBS.showMore}
        variant="secondary"
        size="small"
        busy={loading}
        busyLabel={copy.loadingMore}
        onClick={onMore}
      >
        {copy.more}
      </Button>
    </div>
  );
}

/** Tells the page the chips' counts each time the list is read, so it keeps them while another view is read. */
function useCounted(counts: ConversationCounts | null, onCounts: (counts: ConversationCounts) => void) {
  useEffect(() => {
    if (counts !== null) onCounts(counts);
  }, [counts, onCounts]);
}

/**
 * The view's chats, kept current while it is in view, and older pages added beneath on asking: drawn in the list's
 * column, `list`, beside the chat open.
 */
function Conversations(props: {
  view: ConversationView;
  search: string;
  /** Whether chats of our own messages alone are listed too. */
  ours: boolean;
  list: HTMLElement;
  /** The chips' counts, each time the list is read. */
  onCounts: (counts: ConversationCounts) => void;
}) {
  const { view, search, ours, list, onCounts } = props;
  const { loaded, refresh, retry, loadingOlder, olderFailed, showOlder } = useChats(view, search, ours);
  const latest = valueOfLoad(loaded)?.latest ?? null;
  const pane = useRef<HTMLDivElement>(null);
  const { opened, open: openChat, close, changed, filling } = useOpenChat(pane, loaded.state === "loaded", refresh);
  useLinkedChat(openChat, pane, loaded.state === "loaded");
  useFirstChat(latest?.conversations ?? null, { opened, open: openChat });
  useCounted(latest?.counts ?? null, onCounts);
  const news = useNewChats(latest?.conversations ?? null, opened?.id ?? null);
  // What an action answered stands until the list is read again, which may still hold the chat as it was.
  const [answered, setAnswered] = useState<{ readonly chat: Conversation; readonly over: typeof latest } | null>(null);
  const moved = (chat: Conversation) => {
    setAnswered({ chat, over: latest });
    news.changed(chat);
    changed(chat);
  };
  if (loaded.state !== "loaded")
    return createPortal(
      loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />,
      list,
    );
  const { rows: conversations, next } = loaded.value;
  // At a desk the first chat opens beside the list until another is chosen, as the redesign draws it; a phone lists.
  const isNewer = answered !== null && answered.over === latest && answered.chat.id === opened?.id;
  const open = isNewer ? answered.chat : (conversations.find((each) => each.id === opened?.id) ?? opened);
  return (
    <>
      {createPortal(
        <>
          {conversations.length === 0 ? (
            <Note>{copy.none}</Note>
          ) : (
            <ChatList
              conversations={conversations}
              openId={open?.id ?? null}
              more={next !== null}
              onOpen={(chat) => {
                openChat(chat);
                pane.current?.scrollIntoView({ block: "nearest" });
              }}
            />
          )}
          {olderFailed !== null && next !== null && (
            <PanelFailed onRetry={() => void showOlder()} requestId={olderFailed.requestId} />
          )}
          {next !== null && (
            <More shown={conversations.length} loading={loadingOlder} onMore={() => void showOlder()} />
          )}
        </>,
        list,
      )}
      {/* The chat names itself; the box only holds it. */}
      <div className={styles.pane} ref={pane} data-open={filling ? "" : undefined}>
        {open !== null && (
          <OfALead value={open.lead}>
            <Thread key={open.id} conversation={open} onChanged={moved} onBack={filling ? close : undefined} />
          </OfALead>
        )}
      </div>
      {open !== null && <ChatClient key={open.id} conversation={open} onChanged={moved} />}
      {news.said !== null && <Toast key={news.said}>{news.said}</Toast>}
    </>
  );
}

/** The inbox in one box: the chats of a view with how to narrow them, the chat open, and the client it is with. */
export function MessagesScreen() {
  const [view, setView] = useState<ConversationView>("open");
  const [search, setSearch] = useState("");
  // Clients we have only written to have a chat for our messages, closed until they write: hidden unless asked for.
  const [ours, setOurs] = useState(false);
  const holdsOurs = view === "closed" || view === "all";
  // Kept here, so another view's chips keep their counts while it is read.
  const [counts, setCounts] = useState<Counts>(null);
  const [list, setList] = useState<HTMLElement | null>(null);
  return (
    <div className={styles.inbox}>
      {/* Outside what another view draws anew, so the keyboard keeps its place on the views and in the search. */}
      <div className={styles.list} ref={setList}>
        <div className={styles.tools}>
          <ViewChoice view={view} onView={setView} counts={counts} />
          <Search search={search} onSearch={setSearch} />
          {holdsOurs && (
            <Checkbox
              label={copy.ours}
              checked={ours}
              onChange={(event) => {
                setOurs(event.target.checked);
              }}
            />
          )}
        </div>
      </div>
      {list !== null && (
        <Conversations
          key={`${view}:${search}`}
          view={view}
          search={search}
          ours={holdsOurs && ours}
          list={list}
          onCounts={setCounts}
        />
      )}
    </div>
  );
}

/**
 * The team's rota, with what Care do with it day to day: going on shift, a member's leave, and moving every client of
 * one to another. Under Messages as Care team, and in Settings › Care › Team beside the team's rules.
 */
export function CareTeamScreen() {
  return (
    <div className={form.screen}>
      <Panel titleId="care-team" title={copy.team.title}>
        <CareTeam />
      </Panel>
    </div>
  );
}

/** Settings › Care › Remedies: what Care may offer. */
export function RemediesScreen() {
  return (
    <div className={form.screen}>
      <Panel titleId="remedies" title={copy.remedy.panel}>
        <RemediesPanel />
      </Panel>
    </div>
  );
}

/** Settings › Care › Quick replies. */
export function QuickRepliesScreen() {
  return (
    <div className={form.screen}>
      <Panel titleId="quick-replies" title={copy.quick.panel}>
        <QuickRepliesPanel />
      </Panel>
    </div>
  );
}
