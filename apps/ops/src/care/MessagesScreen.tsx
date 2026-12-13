// Customer Care · Messages (docs/decisions/0129-the-care-inbox.md): the chats on our WhatsApp number, a view at a
// time, the priority ones and then the longest-waiting first, as a list beside the chat open and who it is with.
// The list and the chat read themselves again while in view, and a chat new to the list is said as it comes.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { Toast } from "@maneman/ui/Toast";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { careApi, type Conversation, type ConversationCounts, type ConversationView } from "./care-api.ts";
import { care as copy } from "../content/care.ts";
import { ChatClient } from "./ChatClient.tsx";
import { ChatList } from "./ChatList.tsx";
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

/** How often the list is read again while it is in view, for new chats and the clients' replies. */
const LIST_EVERY_MS = 20_000;

/** How many the chips count, once the list is read: waiting on us, the person's own, and waiting on the client. */
type Counts = ConversationCounts | null;

/** The views, a chip each, every one in sight; the open ones with how many they hold. */
function ViewChoice(props: { view: ConversationView; onView: (view: ConversationView) => void; counts: Counts }) {
  const { view, onView, counts } = props;
  return (
    <div className={styles.views} role="radiogroup" aria-label={copy.show}>
      {VIEWS.map((each) => (
        <ToggleButton
          key={each}
          asRadio
          filled
          pressed={view === each}
          count={each === "closed" || each === "all" ? undefined : counts?.[each]}
          onClick={() => {
            onView(each);
          }}
        >
          {copy.views[each]}
        </ToggleButton>
      ))}
    </div>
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
          icon={ACTION_ICONS.x}
          variant="outline"
          size="small"
          narrow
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

interface Older {
  readonly conversations: readonly Conversation[];
  readonly next: string | null;
}

/** The pages shown as one list: a chat that moved up since an older page was read is shown once, where it is now. */
function shownOf(latest: readonly Conversation[], older: Older | null): Conversation[] {
  const seen = new Set(latest.map((conversation) => conversation.id));
  return [...latest, ...(older?.conversations ?? []).filter((conversation) => !seen.has(conversation.id))];
}

/** The view's older pages, read beneath the latest on asking. */
function useOlder(view: ConversationView, search: string) {
  const [older, setOlder] = useState<Older | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const showOlder = async (cursor: string) => {
    setLoadingOlder(true);
    const answer = await careApi.conversations(view, search, cursor);
    setLoadingOlder(false);
    if (!answer.ok) return;
    setOlder({
      conversations: [...(older?.conversations ?? []), ...answer.body.conversations],
      next: answer.body.next_cursor,
    });
  };
  return { older, loadingOlder, showOlder };
}

/** Beneath the list while the view has older chats: how many it shows, and the next page of them. */
function More({ shown, loading, onMore }: { shown: number; loading: boolean; onMore: () => void }) {
  return (
    <div className={styles.more}>
      <Note>{copy.latest(shown)}</Note>
      <Button icon={ACTION_ICONS.chevronDown} variant="outline" size="small" busy={loading} onClick={onMore}>
        {loading ? copy.loadingMore : copy.more}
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

/** The view's chats, the latest page kept current while it is in view, and older pages added beneath on asking. */
function Conversations(props: {
  view: ConversationView;
  search: string;
  tools: ReactNode;
  /** The chips' counts, each time the list is read. */
  onCounts: (counts: ConversationCounts) => void;
}) {
  const { view, search, tools, onCounts } = props;
  const load = useCallback(() => careApi.conversations(view, search), [view, search]);
  const { loaded, refresh, retry } = useLiveLoad(load, LIST_EVERY_MS, `conversations ${view} ${search}`);
  const { older, loadingOlder, showOlder } = useOlder(view, search);
  const pane = useRef<HTMLDivElement>(null);
  const { opened, open: openChat, close, changed, filling } = useOpenChat(pane, loaded.state === "loaded", refresh);
  useLinkedChat(openChat, pane, loaded.state === "loaded");
  useFirstChat(loaded.state === "loaded" ? loaded.value.conversations : null, { opened, open: openChat });
  useCounted(loaded.state === "loaded" ? loaded.value.counts : null, onCounts);
  const news = useNewChats(loaded.state === "loaded" ? loaded.value.conversations : null, opened?.id ?? null);
  if (loaded.state !== "loaded")
    return (
      <div className={styles.inbox}>
        <div className={styles.list}>
          {tools}
          {loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        </div>
      </div>
    );
  const conversations = shownOf(loaded.value.conversations, older);
  const next = older === null ? loaded.value.next_cursor : older.next;
  // At a desk the first chat opens beside the list until another is chosen, as the redesign draws it; a phone lists.
  const open = conversations.find((each) => each.id === opened?.id) ?? opened;
  return (
    <div className={styles.inbox} data-open={filling ? "" : undefined}>
      <div className={styles.list}>
        {tools}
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
        {next !== null && (
          <More shown={conversations.length} loading={loadingOlder} onMore={() => void showOlder(next)} />
        )}
      </div>
      {/* The chat names itself; the box only holds it. */}
      <div className={styles.pane} ref={pane}>
        {open === null ? (
          <Note>{copy.choose}</Note>
        ) : (
          <Thread
            key={open.id}
            conversation={open}
            onChanged={(chat) => {
              news.changed(chat);
              changed(chat);
            }}
            onBack={filling ? close : undefined}
          />
        )}
      </div>
      {open !== null && <ChatClient key={open.id} conversation={open} />}
      {news.said !== null && <Toast key={news.said}>{news.said}</Toast>}
    </div>
  );
}

/** The inbox in one box: the chats of a view with how to narrow them, the chat open, and the client it is with. */
export function MessagesScreen() {
  const [view, setView] = useState<ConversationView>("open");
  const [search, setSearch] = useState("");
  // Kept here, so another view's chips keep their counts while it is read.
  const [counts, setCounts] = useState<Counts>(null);
  return (
    <Conversations
      key={`${view}:${search}`}
      view={view}
      search={search}
      onCounts={setCounts}
      tools={
        <div className={styles.tools}>
          <ViewChoice view={view} onView={setView} counts={counts} />
          <Search search={search} onSearch={setSearch} />
        </div>
      }
    />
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
