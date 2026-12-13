// What a push shows on the lock screen (./sw.ts; docs/decisions/0388-every-message-in-the-chat.md): that a message
// waits on us, why it comes first and for how long, in words that name no client, since a locked phone is seen by
// others. A tap opens its chat. Its own words, not the console's (../src/content): the worker is built as one file and
// shares no module with the console.

/** What the API puts in a push (src/domain/care/message-alerts.ts). */
interface Pushed {
  readonly chat: string;
  /** Why the chat comes first; null where it does not. */
  readonly reason: keyof typeof REASONS | null;
  /** For how many whole minutes it has waited. */
  readonly waited: number;
}

export interface Notice {
  readonly title: string;
  readonly body: string;
  /** One notification a chat: ringing again replaces the last. */
  readonly tag: string;
  /** The console's page a tap opens. */
  readonly open: string;
}

const REASONS = {
  asked_for_person: "Asked for a person.",
  problem: "Reported a problem.",
  visit_today: "Visit today.",
  visit_tomorrow: "Visit tomorrow.",
} as const;

const NEW_MESSAGE = { title: "New message", body: "Waiting on us." } as const;

/** Shown where a push's words could not be read: every push must show something. */
const UNREAD: Notice = { ...NEW_MESSAGE, tag: "messages", open: "/messages" };

function isPushed(said: unknown): said is Pushed {
  if (typeof said !== "object" || said === null) return false;
  const { chat, reason, waited } = said as Partial<Record<keyof Pushed, unknown>>;
  return (
    typeof chat === "string" &&
    /^[\w-]+$/.test(chat) &&
    (reason === null || (typeof reason === "string" && Object.hasOwn(REASONS, reason))) &&
    typeof waited === "number"
  );
}

/** "5 min", "3 h", as the console counts a wait; the pushes stop within a day. */
const lasted = (minutes: number): string =>
  minutes < 60 ? `${String(minutes)} min` : `${String(Math.floor(minutes / 60))} h`;

export function noticeOf(said: unknown): Notice {
  if (!isPushed(said)) return UNREAD;
  const { chat, reason, waited } = said;
  const at = { tag: chat, open: `/messages#chat-${chat}` };
  if (reason === null) return { ...NEW_MESSAGE, ...at };
  const body = waited < 1 ? REASONS[reason] : `${REASONS[reason]} Waiting ${lasted(waited)}.`;
  return { title: "Priority message", body, ...at };
}

/** The page a tap opens; the chats, where the worker before this one showed the notification and kept none with it. */
export const pageOf = (kept: Partial<Pick<Notice, "open">> | null): string => kept?.open ?? UNREAD.open;
