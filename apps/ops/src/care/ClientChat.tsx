// A client's chats with Care on their own page: the Messages tab's thread, found by their numbers, and their Care
// person in the page's head. Both read the inbox, so a person without it sees neither.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Stack } from "@maneman/ui/Layout";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { hasNumber } from "@rules/lib/has-number.ts";
import { useCallback, useState, type ReactNode } from "react";
import { care as copy } from "../content/care.ts";
import { useAccess } from "../lib/access.ts";
import { phoneWords } from "../lib/phone.ts";
import { careApi, type Conversation } from "./care-api.ts";
import { Thread } from "./Thread.tsx";

/** Whose chats, and every number they write from: the one they sign in with, and any second one. */
interface Theirs {
  readonly clientId: string;
  readonly numbers: readonly string[];
}

/**
 * The client's chats, the last written in first, searched for by the last ten digits of each number; none where they
 * have none, and where the inbox is not to be read, which is then not asked.
 */
function useChats({ clientId, numbers }: Theirs, read = true) {
  const asked = numbers
    .filter(hasNumber)
    .map((number) => number.slice(-10))
    .join(" ");
  const load = useCallback(async () => {
    const chats = new Map<string, Conversation>();
    const searches = read && asked !== "" ? asked.split(" ") : [];
    for (const answer of await Promise.all(searches.map((digits) => careApi.conversations("all", digits)))) {
      if (!answer.ok) return answer;
      for (const chat of answer.body.conversations) if (chat.person?.id === clientId) chats.set(chat.id, chat);
    }
    const latest = [...chats.values()].sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
    return { ok: true as const, body: latest };
  }, [clientId, asked, read]);
  return useLoad(load);
}

/** Their chats, one for each number: the last written in first shown, and then the one chosen, whatever is written since. */
function Chats({ chats, latest }: { readonly chats: readonly Conversation[]; readonly latest: Conversation }) {
  const [chosen, setChosen] = useState(latest.id);
  const shown = chats.find((chat) => chat.id === chosen) ?? latest;
  const thread = <Thread key={shown.id} conversation={shown} />;
  if (chats.length === 1) return thread;
  return (
    <Stack>
      <Toolbar label={copy.clientChat.numbers}>
        <Segmented
          label={copy.clientChat.numbers}
          options={chats.map((chat) => [chat.id, phoneWords(chat.mobile)] as const)}
          value={shown.id}
          onChange={setChosen}
        />
      </Toolbar>
      {thread}
    </Stack>
  );
}

function Chat({ none, ...theirs }: Theirs & { readonly none: ReactNode }) {
  const [loaded, retry] = useChats(theirs);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const [latest] = loaded.value;
  if (latest === undefined) return <EmptyState look="next" line={copy.clientChat.none} action={none} />;
  return <Chats chats={loaded.value} latest={latest} />;
}

/** The Messages tab: their chat, one for each number they have written from, or that there is none and how to start one. */
export function ClientChat(props: Theirs & { readonly none: ReactNode }) {
  const mayRead = useAccess().mayCall("GET /api/conversations");
  return mayRead ? <Chat {...props} /> : <EmptyState look="next" line={copy.clientChat.none} action={props.none} />;
}

/**
 * The client's Care person, for the page's head: null until read, where the person may not read the inbox, and where
 * the client has none yet.
 */
export function useCarePerson(theirs: Theirs): string | null {
  const mayRead = useAccess().mayCall("GET /api/conversations");
  const [loaded] = useChats(theirs, mayRead);
  const latest = mayRead && loaded.state === "loaded" ? loaded.value[0] : undefined;
  return latest === undefined ? null : (latest.care_name ?? latest.care_person);
}
