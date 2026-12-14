// What the tests of Instagram's messages share (docs/decisions/0414-instagram-in-the-inbox.md): its chats as the provider
// gives them, a run of the cron's read, and the console's calls. Every account, name, number and word is made up.

import { env } from "cloudflare:workers";
import { INSTAGRAM } from "../../../src/config/instagram.ts";
import { takeInstagram } from "../../../src/domain/care/instagram.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { MINUTE_MS } from "../../../src/lib/durations.ts";
import { instagramKey } from "../../../src/lib/instagram-account.ts";
import { createLogger } from "../../../src/log.ts";
import type { InstagramChat, InstagramMessage, InstagramProvider } from "../../../src/providers/instagram.ts";
import type { SendResult } from "../../../src/providers/messaging/index.ts";
import { appFor, fakeDependencies, NOW, request } from "../helpers.ts";

export const RAHUL = "901000000000001";
export const KEY = instagramKey(RAHUL);
export const ago = (minutes: number): Date => new Date(NOW.getTime() - minutes * MINUTE_MS);

export const message = (id: string, minutes: number, over: Partial<InstagramMessage> = {}): InstagramMessage => ({
  ...{ id, at: ago(minutes), ours: false, text: "Can I swim with it?", photoUrl: null },
  ...over,
});
export const chatOf = (messages: readonly InstagramMessage[], over: Partial<InstagramChat> = {}): InstagramChat => ({
  ...{ accountId: RAHUL, name: "rahul.verma", movedAt: messages.at(-1)?.at ?? NOW, messages, unread: 0 },
  ...over,
});

/** Instagram with these pages of chats, the answers it is given, and the photographs it is asked for. */
export function instagram(pages: readonly (readonly InstagramChat[])[], result?: SendResult) {
  const sent: { to: string; text: string }[] = [];
  const read: (string | null)[] = [];
  const provider: InstagramProvider = {
    chats: (after) => {
      read.push(after);
      const at = after === null ? 0 : Number(after);
      const next = at + 1 < pages.length ? String(at + 1) : null;
      return Promise.resolve({ ok: true, chats: pages[at] ?? [], unread: 0, after: next });
    },
    reply: (to, text) => {
      sent.push({ to, text });
      return Promise.resolve(result ?? { ok: true, providerMessageId: `ours-${String(sent.length)}` });
    },
    readPhoto: () => Promise.resolve({ ok: false, gone: false }),
  };
  return { provider, sent, read };
}

export const copied: string[] = [];
export const take = (
  provider: InstagramProvider,
  over: { accounts?: "everyone" | readonly string[]; calls?: number; now?: Date; isLate?: () => boolean } = {},
) =>
  takeInstagram({
    ...{ db: env.DB, instagram: provider, accounts: over.accounts ?? "everyone", now: over.now ?? NOW },
    ...{ budget: createCallBudget(over.calls ?? 40), log: createLogger(), isLate: over.isLate ?? (() => false) },
    copyPhoto: (id) => {
      copied.push(id);
      return Promise.resolve();
    },
  });

/** Our account linked this many minutes ago, and last read a minute ago. */
export const linkedAgo = (minutes: number) =>
  env.DB.prepare("INSERT INTO instagram_reads (account_id, linked_at, read_at) VALUES (?1, ?2, ?3)")
    .bind(INSTAGRAM.accountId, ago(minutes).toISOString(), ago(1).toISOString())
    .run();

export const ops = (provider: InstagramProvider | null = instagram([]).provider, now = NOW) =>
  appFor("local", fakeDependencies({ instagram: provider, now: () => now }), {}, "ops");
export const posted = (path: string, body: object, app = ops()) =>
  request(app, path, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
export const chatId = async (): Promise<string> =>
  (await env.DB.prepare("SELECT id FROM conversations WHERE mobile_e164 = ?1").bind(KEY).first<string>("id")) ?? "";
export interface Thread {
  readonly conversation: {
    readonly person: { readonly id: string; readonly name: string } | null;
    readonly instagram: string | null;
    readonly state: string;
    readonly waiting_since: string | null;
  };
  readonly items: readonly {
    readonly kind: string;
    readonly text: string | null;
    readonly author?: string;
    readonly delivery?: string | null;
  }[];
}
export const thread = async (): Promise<Thread> =>
  (await request(ops(), `/api/conversations/${await chatId()}`)).json<Thread>();
export const said = async () => (await thread()).items.map(({ kind, text }) => `${kind}: ${text ?? ""}`);
