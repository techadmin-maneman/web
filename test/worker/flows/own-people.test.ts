// Someone with a message ops wrote on its way to them (src/domain/flows/own-sends.ts) who is merged, asks for their data
// or is erased: it follows the person and their own word on it, and what they are given says what it said. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import type { OutboundMessage } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../helpers.ts";
import { aConsent } from "../fixtures/index.ts";
import { eraseByMobile } from "../erasing.ts";
import { FIRST, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "../merging/merged.ts";
import { added, passAll } from "../messages/own-message-fixtures.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { remindOfCredits } from "./timed-pass.ts";

const EVENING = new Date("2026-09-21T12:30:00.000Z");
const LATER = new Date(EVENING.getTime() + 3_600_000);
const SAID = "Hi Arjun, sorry this day went.\nPick another: https://maneman.in/book";

const agrees = (personId: string, granted: 0 | 1, at: Date) =>
  aConsent(personId, { purpose: "whatsapp_launches", granted, created_at: at.toISOString() });

let message = "";
beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await twoRecords();
  await agrees(MERGED, 1, new Date("2026-09-01T06:30:00.000Z"));
  await grantCredits(env.DB, {
    personId: MERGED,
    visits: 1,
    source: "ops",
    sourceId: "o1",
    expiresAt: new Date("2026-10-21T18:29:59.999Z"),
    now: new Date("2026-01-05T12:30:00.000Z"),
  }).run();
  const id = await added();
  await env.DB.prepare("UPDATE message_wordings SET name = 'words_w1' WHERE message = ?1").bind(id).run();
  await passAll(id);
  await env.DB.prepare(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT flow_id, version + 1, live_at, ?1, replace(definition, '"credits_expiring_v2"', ?2)
     FROM flow_versions WHERE flow_id = 'credits' ORDER BY version DESC LIMIT 1`,
  )
    .bind(ENGINE, `"${id}"`)
    .run();
  const written = await remindOfCredits(EVENING);
  expect(written).toHaveLength(1);
  message = written[0] ?? "";
});

/** Who the provider is handed the message for, as it is sent an hour after it was queued. */
async function sending(): Promise<string[]> {
  const sent: OutboundMessage[] = [];
  const deps = fakeDependencies({
    now: () => LATER,
    messaging: {
      send: (each) => {
        sent.push(each);
        return Promise.resolve({ ok: true, providerMessageId: "wa-1" });
      },
      connection: () => Promise.resolve({ open: true }),
    },
  });
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
  await sendMessage({ db: env.DB, config: config({ msg91 }), deps, log, messageId: message });
  return sent.map(({ to }) => to);
}
const row = () => rows("SELECT person_id, state, last_error, text FROM outbound_messages");

describe("a message ops wrote, queued to someone", () => {
  it("goes once after a merge, to the record kept", async () => {
    expect(await merge(KEPT, MERGED, EVENING)).toBe("merged");
    expect(await sending()).toEqual([FIRST]);
    expect(await row()).toEqual([{ person_id: KEPT, state: "sent", last_error: null, text: SAID }]);
    expect(await sending()).toEqual([]);
    expect(await remindOfCredits(LATER)).toEqual([]);
  });

  it("does not go after a merge where the record kept had stopped its kind since", async () => {
    await agrees(KEPT, 0, EVENING);
    expect(await merge(KEPT, MERGED, EVENING)).toBe("merged");
    expect(await sending()).toEqual([]);
    expect(await row()).toMatchObject([{ state: "skipped", last_error: "no consent to its kind of message" }]);
  });

  it("is given in their data in the words it went in, and as what its step did", async () => {
    expect(await sending()).toEqual([SECOND]);
    const data = await readPersonData(env.DB, env.BACKUPS, MERGED);
    expect(data.messages).toMatchObject([{ kind: "flow_message", text: SAID, state: "sent" }]);
    expect(data.flow_steps).toMatchObject([{ kind: "message", message: "flow_message", result: "sent" }]);
  });

  it("does not go once they are erased, and the message ops wrote stays for others", async () => {
    expect(await eraseByMobile(SECOND, EVENING)).not.toBeNull();
    expect(await sending()).toEqual([]);
    expect(await row()).toMatchObject([{ state: "skipped", last_error: "person erased" }]);
    expect(await rows("SELECT name FROM flow_messages")).toEqual([{ name: "Pick another day" }]);
  });

  it("keeps no words of it once they are erased after it went", async () => {
    await sending();
    expect(await eraseByMobile(SECOND, LATER)).not.toBeNull();
    expect(await row()).toMatchObject([{ state: "sent", text: null }]);
    expect(await remindOfCredits(new Date("2026-10-14T12:30:00.000Z"))).toEqual([]);
  });
});
