// Someone writing to our WhatsApp number, as MSG91's webhook brings it: what the tests of the leads and chats that
// makes share. Every name and number is made up.

import { env } from "cloudflare:workers";
import type { Settings } from "../../../src/config/settings.ts";
import { appFor, fakeDependencies, fakeQueue, LOCAL_SETTINGS, NOW, request } from "../helpers.ts";

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};

/** The number the tests' new person writes from. */
export const WRITER = "+919811112222";

interface Said {
  readonly from?: string;
  /** What they call themselves on WhatsApp; left out, WhatsApp gives none. */
  readonly name?: string;
  readonly at?: Date;
  /** The database it is written to, where a test needs one that fails. */
  readonly db?: D1Database;
}

/** A message to our number. */
export const writes = (text: string, { from = WRITER, name, at = NOW, db }: Said = {}) =>
  request(
    appFor("local", fakeDependencies({ now: () => at }), { messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 } }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        customerNumber: from.slice(1),
        uuid: crypto.randomUUID(),
        direction: "0",
        text,
        ...(name === undefined ? {} : { customerName: name }),
      }),
    },
    { MESSAGE_QUEUE: fakeQueue(), ...(db === undefined ? {} : { DB: db }) },
  );

export interface Writer {
  readonly id: string;
  readonly name: string;
  readonly created_at: string;
  readonly contactable: number;
  readonly name_from_whatsapp: number;
  readonly not_client_at: string | null;
}

export const writerOf = (mobile = WRITER) =>
  env.DB.prepare(
    `SELECT id, name, created_at, contactable, name_from_whatsapp, not_client_at FROM people WHERE mobile_e164 = ?1`,
  )
    .bind(mobile)
    .first<Writer>();

export const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
