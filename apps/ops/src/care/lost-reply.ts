// A reply written in a chat's box whose answer never came. Its key is kept, so the same words pressed again are not sent
// twice; once a read of the chat shows it and its words have left the box, the key goes, and the same words written later
// are a reply of their own. Kept here, not in the box (./Composer.tsx), which is drawn anew for each chat.

import { whoami } from "../lib/access.ts";
import { careApi, type ChatThread } from "./care-api.ts";

type Item = ChatThread["items"][number];
type Reply = Extract<Item, { kind: "in" | "out" | "note" }>;

/** What a reply is known by: its words, and its photograph's ID where one went with it. */
interface Written {
  readonly text: string;
  readonly photoId: string | null;
}

interface Lost extends Written {
  readonly by: string;
  /** When each reply the chat showed as it was pressed went: none of them is this one. */
  readonly before: ReadonlySet<string>;
}

const LOST = new Map<string, readonly Lost[]>();

const isReply = (item: Item): item is Reply => item.kind === "out";
const isSame = (one: Written, other: Written) => one.text === other.text && one.photoId === other.photoId;

/** Forgets a reply that has been answered. */
export function forgetLost(chatId: string, written: Written): void {
  LOST.set(
    chatId,
    (LOST.get(chatId) ?? []).filter((each) => !isSame(each, written)),
  );
}

/** Keeps a reply whose answer was lost; pressed again and lost again, it is still the first one that is looked for. */
export async function keepLost(chat: ChatThread, written: Written): Promise<void> {
  const before = new Set(chat.items.filter(isReply).map(({ at }) => at));
  const me = await whoami();
  const { id } = chat.conversation;
  const kept = LOST.get(id) ?? [];
  if (!me.ok || kept.some((each) => isSame(each, written))) return;
  LOST.set(id, [...kept, { ...written, by: me.body.signed_in_as, before }]);
}

/** Ends the wait for a lost reply the chat shows: its key is let go, so the same words are a new reply from here. */
export function settleLost(chatId: string, written: Written): void {
  forgetLost(chatId, written);
  careApi.letGoReply(chatId, written.text, written.photoId);
}

/** The lost replies this read of the chat shows, each with what became of it. */
export function foundLost({ conversation: { id }, items }: ChatThread) {
  return (LOST.get(id) ?? []).flatMap((lost) => {
    const shown = items
      .filter(isReply)
      .find(
        (item) =>
          !lost.before.has(item.at) &&
          item.author.toLowerCase() === lost.by.toLowerCase() &&
          isSame(lost, { text: item.text ?? "", photoId: item.photo?.id ?? null }),
      );
    if (shown === undefined) return [];
    return [{ text: lost.text, photoId: lost.photoId, delivery: shown.delivery }];
  });
}
