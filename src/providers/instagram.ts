// Our Instagram account's messages, read and answered through Meta's Graph API under the Page's own token
// (docs/decisions/0414-instagram-in-the-inbox.md; developers.facebook.com, "Conversations API" and "Send API"). One call
// gives the chats that moved last, each with its latest messages: Meta gives no more than the latest 20 of a chat. The
// token goes in a header, so no URL a proxy logs holds it, and the answers' own paging links, which do hold it, are
// never followed or logged.

import { z } from "zod";
import { INSTAGRAM, INSTAGRAM_FILE_HOSTS } from "../config/instagram.ts";
import { PHOTO_LINE, photosLine, photoWords } from "../policy/chat-photos.ts";
import { GRAPH_VERSION, refusalOf } from "./conversions/meta.ts";
import type { PhotoRead, SendResult } from "./messaging/index.ts";
import { readPhotoAt } from "./photo-read.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "./vendor-fetch.ts";

const TIMEOUT_MS = 15_000;

/** How many chats one read gives, the latest to move first. */
const CHATS_PER_READ = 25;

/** A message in a chat with our account, whichever way it went. */
export interface InstagramMessage {
  /** Instagram's ID for it: one read again is filed once. */
  readonly id: string;
  readonly at: Date;
  /** Sent by us: from the console, or by whoever holds our account, in Instagram's own app. */
  readonly ours: boolean;
  readonly text: string;
  /** Where Instagram holds the first photograph in it. */
  readonly photoUrl: string | null;
}

export interface InstagramChat {
  /** Instagram's ID for the other person's account, as our account alone is given it. */
  readonly accountId: string;
  /** Their account's name, "rahul.verma". */
  readonly name: string;
  readonly movedAt: Date;
  /** The oldest first. */
  readonly messages: readonly InstagramMessage[];
  /** How many more came in an answer we cannot read. */
  readonly unread: number;
}

type ChatsRead =
  | {
      readonly ok: true;
      readonly chats: readonly InstagramChat[];
      /** How many more came in an answer we cannot read. */
      readonly unread: number;
      readonly after: string | null;
    }
  | { readonly ok: false; readonly detail: string };

export interface InstagramProvider {
  /** The chats that moved last, the latest first; those after a page's `after`, where one is given. */
  chats(after: string | null): Promise<ChatsRead>;
  /** An answer in the team's own words, to someone who wrote to us within Instagram's window. */
  reply(accountId: string, text: string): Promise<SendResult>;
  readPhoto(url: string): Promise<PhotoRead>;
}

const FIELDS =
  "id,updated_time,participants,messages.limit(20){id,created_time,from,message,story,shares,is_unsupported," +
  "attachments{mime_type,image_data{url},video_data{url}}}";

// Meta writes a moment as "2026-12-14T07:04:11+0000", which no ISO reader takes.
const Moment = z.string().transform((text, context) => {
  const at = new Date(text.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  if (!Number.isNaN(at.getTime())) return at;
  context.addIssue({ code: "custom", message: "not a moment" });
  return z.NEVER;
});

const Party = z.looseObject({ id: z.string().min(1).max(64), username: z.string().max(100).optional() });

const Attachment = z.looseObject({
  mime_type: z.string().optional(),
  image_data: z.looseObject({ url: z.string().optional() }).optional(),
  video_data: z.unknown().optional(),
});

const Message = z.looseObject({
  id: z.string().min(1).max(400),
  created_time: Moment,
  from: Party,
  message: z.string().default(""),
  story: z.looseObject({ mention: z.unknown().optional() }).optional(),
  shares: z.unknown().optional(),
  is_unsupported: z.boolean().optional(),
  attachments: z.looseObject({ data: z.array(Attachment) }).optional(),
});

const Chat = z.looseObject({
  updated_time: Moment,
  participants: z.looseObject({ data: z.array(Party) }),
  messages: z.looseObject({ data: z.array(z.unknown()) }).optional(),
});

const Page = z.looseObject({
  data: z.array(z.unknown()),
  paging: z
    .looseObject({ cursors: z.looseObject({ after: z.string() }).optional(), next: z.string().optional() })
    .optional(),
});

const Sent = z.looseObject({ message_id: z.string().min(1).max(400) });

/** The line for what came that is no words; null where it is words alone. */
function fileLine(message: z.infer<typeof Message>): string | null {
  const files = message.attachments?.data ?? [];
  const photos = files.filter(({ image_data: image }) => image !== undefined).length;
  if (photos > 0) return photos === 1 ? PHOTO_LINE : photosLine(photos);
  const [file] = files;
  if (file?.video_data !== undefined) return "Sent a video";
  if (file !== undefined) return file.mime_type?.startsWith("audio/") === true ? "Sent a voice note" : "Sent a file";
  if (message.shares !== undefined) return "Shared a post";
  if (message.story !== undefined)
    return message.story.mention === undefined ? "Answered our story" : "Mentioned us in their story";
  return message.is_unsupported === true ? "Sent something only Instagram can show" : null;
}

/** What Care read of it: their words, the line for a file, or the two together. Null for one with nothing to read. */
function wordsOf(message: z.infer<typeof Message>): string | null {
  const said = message.message.trim();
  const line = fileLine(message);
  if (line === PHOTO_LINE) return photoWords(said);
  if (line === null) return said === "" ? null : said;
  return said === "" ? line : `${line}: ${said}`;
}

/** Where Meta keeps a photograph they sent; null for none, and for an address that is not Meta's own. */
function photoAt(address: string | undefined): string | null {
  const url = address === undefined ? null : URL.parse(address);
  return url?.protocol === "https:" && INSTAGRAM_FILE_HOSTS.test(url.hostname) ? url.href : null;
}

const UNREADABLE = "unreadable";
type Unreadable = typeof UNREADABLE;

/** A message as the inbox takes it; null for one Meta gave with nothing to read, as a message taken back is. */
function messageIn(given: unknown): InstagramMessage | null | Unreadable {
  const message = Message.safeParse(given).data;
  if (message === undefined) return UNREADABLE;
  const text = wordsOf(message);
  if (text === null) return null;
  const photo = message.attachments?.data.find(({ image_data: image }) => image !== undefined)?.image_data;
  return {
    id: message.id,
    at: message.created_time,
    ours: message.from.id === INSTAGRAM.accountId,
    text,
    photoUrl: photoAt(photo?.url),
  };
}

function chatIn(given: unknown): InstagramChat | Unreadable {
  const chat = Chat.safeParse(given).data;
  const them = chat?.participants.data.find((party) => party.id !== INSTAGRAM.accountId);
  if (chat === undefined || them === undefined) return UNREADABLE;
  // Meta gives the latest first, its times to the second: turned round, two of one second stay in the order they were sent.
  const all = (chat.messages?.data ?? []).map(messageIn).reverse();
  const messages = all.filter((each) => each !== null && each !== UNREADABLE);
  return {
    accountId: them.id,
    name: them.username ?? "",
    movedAt: chat.updated_time,
    messages: messages.sort((one, other) => one.at.getTime() - other.at.getTime()),
    unread: all.filter((each) => each === UNREADABLE).length,
  };
}

export function createInstagram(token: string, deps: VendorFetchDependencies): InstagramProvider {
  const page = `https://graph.facebook.com/${GRAPH_VERSION}/${INSTAGRAM.pageId}`;
  const headers = { Authorization: `Bearer ${token}` };
  return {
    async chats(after) {
      const query = new URLSearchParams({
        platform: "instagram",
        limit: String(CHATS_PER_READ),
        fields: FIELDS,
        ...(after === null ? {} : { after }),
      });
      const call = { vendor: "instagram", step: "read_chats", timeoutMs: TIMEOUT_MS } as const;
      const answer = await vendorFetch(deps, call, `${page}/conversations?${query.toString()}`, { headers });
      if (answer instanceof VendorUnreachable) return { ok: false, detail: answer.message };
      const body: unknown = await answer.json().catch(() => null);
      if (!answer.ok) return { ok: false, detail: refusalOf(body, answer.status, token) };
      const read = Page.safeParse(body).data;
      if (read === undefined) return { ok: false, detail: "an answer we cannot read" };
      const next = read.paging?.next === undefined ? null : (read.paging.cursors?.after ?? null);
      const all = read.data.map(chatIn);
      const chats = all.filter((each) => each !== UNREADABLE);
      return { ok: true, chats, unread: all.length - chats.length, after: next };
    },
    async reply(accountId, text) {
      const call = { vendor: "instagram", step: "reply", timeoutMs: TIMEOUT_MS } as const;
      const answer = await vendorFetch(deps, call, `${page}/messages`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: { id: accountId }, messaging_type: "RESPONSE", message: { text } }),
      });
      if (answer instanceof VendorUnreachable)
        return { ok: false, transient: true, unconfirmed: answer.timedOut, detail: answer.message };
      const body: unknown = await answer.json().catch(() => null);
      if (!answer.ok) {
        const transient = answer.status >= 500 || answer.status === 429;
        return { ok: false, transient, detail: refusalOf(body, answer.status, token) };
      }
      return { ok: true, providerMessageId: Sent.safeParse(body).data?.message_id ?? null };
    },
    readPhoto: (url) => readPhotoAt(deps, { vendor: "instagram", hosts: INSTAGRAM_FILE_HOSTS }, url),
  };
}
