// Care's "Not a client" beside a chat (src/domain/care/mark-not-a-client.ts, src/domain/clients/not-a-client.ts;
// docs/decisions/0396-whoever-writes-is-a-lead.md): the lead and the Care person go and the chat closes, until it is
// pressed again or they do more than write. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markNotAClient } from "../../../src/domain/care/mark-not-a-client.ts";
import { MINUTE_MS } from "../../../src/lib/durations.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { aHold, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";
import * as consultations from "../site/consultations-fixtures.ts";
import { rows, WRITER, writerOf, writes } from "./whatsapp-writer.ts";

const CARE = "care@maneman.test";
const care = () => opsAs(person(CARE));
const queues = () => ({ CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() });
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MINUTE_MS);

interface Chat {
  readonly id: string;
  readonly state: string;
  readonly not_a_client: boolean | null;
  readonly care_person: string | null;
}

const chatOf = async (): Promise<Chat> => {
  const listed = await (await request(care(), "/api/conversations?view=all")).json<{ conversations: Chat[] }>();
  const [first] = listed.conversations;
  if (first === undefined) throw new Error("no chat");
  return first;
};
const mark = async (notAClient: boolean, id?: string) =>
  post(care(), `/api/conversations/${id ?? (await chatOf()).id}/not-a-client`, { not_a_client: notAClient });
const recordOf = async () => (await request(care(), `/api/clients/${(await writerOf())?.id ?? ""}`)).json();
const formLead = () =>
  request(
    consultations.site(),
    "/api/lead",
    consultations.post({
      name: "Rohit Verma",
      mobile: WRITER.slice(3),
      consent: true,
      terms: true,
      turnstile_token: "token",
    }),
    queues(),
  );

/** The database, with `act` done between what the mark reads and the batch it then writes. */
const actingBetween = (act: () => Promise<unknown>) => {
  let done = false;
  return new Proxy(env.DB, {
    get(db, key) {
      if (key === "batch")
        return async (statements: D1PreparedStatement[]) => {
          if (!done) {
            done = true;
            await act();
          }
          return db.batch(statements);
        };
      const value: unknown = Reflect.get(db, key);
      return typeof value === "function" ? (value.bind(db) as unknown) : value;
    },
  });
};
const marking = (conversationId: string, marked: boolean) => ({
  conversationId,
  marked,
  actor: { kind: "staff", id: CARE } as const,
  requestId: "mark",
  now: NOW,
});
const chatAudit = () => rows("SELECT action FROM audit_log WHERE action LIKE 'chat.%' ORDER BY rowid");

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff(CARE, ["customer_care:manage:national"]);
  await writes("We sell packing tape", { name: "Tape House", at: ago(30) });
});

describe("Not a client", () => {
  it("takes the lead and the Care person away and closes the chat, audited once", async () => {
    expect(await chatOf()).toMatchObject({ state: "open", not_a_client: false, care_person: CARE });
    expect(await recordOf()).toMatchObject({
      not_a_client: false,
      lead: { since: ago(30).toISOString(), source: "whatsapp" },
    });

    const { id } = await chatOf();
    const answer = await mark(true, id);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({
      conversation: { id, state: "closed", not_a_client: true, care_person: null },
    });
    expect((await mark(true, id)).status).toBe(200);

    expect(await rows("SELECT id FROM leads")).toEqual([]);
    expect(await rows("SELECT person_id FROM care_owners")).toEqual([]);
    expect(await rows("SELECT closed_by, close_reason FROM conversations")).toEqual([
      { closed_by: CARE, close_reason: "other" },
    ]);
    expect(await recordOf()).toMatchObject({ not_a_client: true, lead: null });
    const writer = await writerOf();
    expect(await rows("SELECT action, subject_id, detail FROM audit_log WHERE action LIKE 'chat.%'")).toEqual([
      { action: "chat.not_a_client", subject_id: id, detail: JSON.stringify({ person: writer?.id }) },
    ]);
  });

  it("leaves the Leads list and its count for neither list, and stays so when they write again", async () => {
    const listed = async () => {
      const [found, list] = await Promise.all([
        post(care(), "/api/leads/find", {}).then((res) =>
          res.json<{ leads: { name: string }[]; counts: { open: number } }>(),
        ),
        request(care(), "/api/clients").then((res) =>
          res.json<{ clients: { name: string }[]; counts: { all: number } }>(),
        ),
      ]);
      return {
        leads: found.leads.map(({ name }) => name),
        open: found.counts.open,
        clients: list.clients.map(({ name }) => name),
        all: list.counts.all,
      };
    };
    const neither = { leads: [], open: 0, clients: [], all: 0 };
    expect(await listed()).toEqual({ ...neither, leads: ["Tape House"], open: 1 });
    await mark(true);
    expect(await listed()).toEqual(neither);

    await writes("Any order today?", { name: "Tape House" });
    expect(await chatOf()).toMatchObject({ state: "open", not_a_client: true, care_person: null });
    expect(await rows("SELECT id FROM leads")).toEqual([]);
    expect(await listed()).toEqual(neither);
  });

  it("pressed again makes them the lead they were, from when they first wrote, and opens the chat it closed", async () => {
    await mark(true);
    const answer = await mark(false);
    expect(await answer.json()).toMatchObject({
      conversation: { state: "open", not_a_client: false, care_person: CARE },
    });

    const writer = await writerOf();
    expect(writer?.not_client_at).toBeNull();
    expect(await rows("SELECT person_id, source, created_at FROM leads")).toEqual([
      { person_id: writer?.id, source: "whatsapp", created_at: ago(30).toISOString() },
    ]);
    expect(await rows("SELECT t.via, t.person_id FROM leads l JOIN touches t ON t.id = l.touch_id")).toEqual([
      { via: "whatsapp", person_id: writer?.id },
    ]);
    expect(await rows("SELECT closed_at, closed_by, close_reason FROM conversations")).toEqual([
      { closed_at: null, closed_by: null, close_reason: null },
    ]);
    expect(await rows("SELECT action FROM audit_log WHERE action LIKE 'chat.%' ORDER BY rowid")).toEqual([
      { action: "chat.not_a_client" },
      { action: "chat.a_lead_again" },
    ]);
  });

  it("pressed again leaves a chat that was closed before it closed", async () => {
    const { id } = await chatOf();
    await env.DB.prepare(
      "UPDATE conversations SET state = 'closed', closed_at = ?1, closed_by = ?2, close_reason = 'booking'",
    )
      .bind(ago(10).toISOString(), CARE)
      .run();
    await mark(true, id);
    expect(await (await mark(false, id)).json()).toMatchObject({
      conversation: { state: "closed", not_a_client: false },
    });
    expect(await rows("SELECT closed_at, close_reason FROM conversations")).toEqual([
      { closed_at: ago(10).toISOString(), close_reason: "booking" },
    ]);
  });

  it("pressed again puts a chat we had answered back to waiting on them", async () => {
    const { id } = await chatOf();
    const messaging: MessagingProvider = {
      send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" }),
      connection: () => Promise.resolve({ open: true }),
      reply: () => Promise.resolve({ ok: true, providerMessageId: "wa-2" }),
    };
    const access = { verify: () => Promise.resolve({ ok: true as const, identity: person(CARE) }) };
    const answering = appFor("local", fakeDependencies({ messaging, access }), {}, "ops");
    expect((await post(answering, `/api/conversations/${id}/replies`, { text: "Not for now, thank you" })).status).toBe(
      200,
    );
    await mark(true, id);
    expect(await (await mark(false, id)).json()).toMatchObject({ conversation: { state: "waiting" } });
  });

  it("lifts by itself once they leave their number, and may not be pressed again", async () => {
    await mark(true);
    expect((await formLead()).status).toBe(201);

    expect(await chatOf()).toMatchObject({ not_a_client: null });
    expect(await recordOf()).toMatchObject({ not_a_client: false, lead: { source: "form" } });
    const refused = await mark(true);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["not_a_client"] } });
    expect(await rows("SELECT source FROM leads")).toEqual([{ source: "form" }]);
  });

  it("is refused whole where they leave their number as it is pressed", async () => {
    const { id } = await chatOf();
    const answer = await markNotAClient(actingBetween(formLead), marking(id, true));
    expect(answer).toBe("did_more");
    expect(await chatOf()).toMatchObject({ state: "open", not_a_client: null, care_person: CARE });
    expect(await rows("SELECT source FROM leads ORDER BY source")).toEqual([
      { source: "form" },
      { source: "whatsapp" },
    ]);
    expect(await chatAudit()).toEqual([]);
  });

  it("pressed by two at once is marked, and taken back, once", async () => {
    const { id } = await chatOf();
    expect(
      await markNotAClient(
        actingBetween(() => mark(true, id)),
        marking(id, true),
      ),
    ).toBe("done");
    expect(await chatAudit()).toEqual([{ action: "chat.not_a_client" }]);

    const touches = await rows("SELECT id FROM touches");
    expect(
      await markNotAClient(
        actingBetween(() => mark(false, id)),
        marking(id, false),
      ),
    ).toBe("done");
    expect(await chatAudit()).toEqual([{ action: "chat.not_a_client" }, { action: "chat.a_lead_again" }]);
    expect(await rows("SELECT source FROM leads")).toEqual([{ source: "whatsapp" }]);
    expect(await rows("SELECT id FROM touches")).toEqual(touches);
    expect(await chatOf()).toMatchObject({ state: "open", not_a_client: false, care_person: CARE });
  });

  it("is refused for someone who has booked, or holds a time", async () => {
    const writer = await writerOf();
    const technician = await aTechnician();
    const hold = await aHold({ person_id: writer?.id ?? "", technician_id: technician.id ?? "" });
    expect((await mark(true)).status).toBe(400);
    await env.DB.prepare("UPDATE slot_holds SET state = 'released' WHERE id = ?1").bind(hold.id).run();
    expect(await chatOf()).toMatchObject({ not_a_client: false });

    await aVisit({ person_id: writer?.id ?? "" });
    await env.DB.prepare("UPDATE people SET client_since = ?1").bind(NOW.toISOString()).run();
    expect(await chatOf()).toMatchObject({ not_a_client: null });
    expect((await mark(true)).status).toBe(400);
    expect(await recordOf()).toMatchObject({ lead: null, not_a_client: false });
    expect(await rows("SELECT source FROM leads")).toEqual([{ source: "whatsapp" }]);
  });

  it("is not found for no chat, nor for one only a STOP was written in", async () => {
    expect((await mark(true, crypto.randomUUID())).status).toBe(404);
    await writes("STOP", { from: "+919811113333" });
    const stopped = await env.DB.prepare("SELECT id FROM conversations WHERE person_id IS NULL").first<{
      id: string;
    }>();
    expect((await mark(true, stopped?.id)).status).toBe(404);
  });

  it("stands in a chat whose number is someone else's now, and is changed there no more", async () => {
    await mark(true);
    const { id } = await chatOf();
    for (const table of ["conversations", "people"])
      await env.DB.prepare(
        `UPDATE ${table} SET mobile_e164 = 'released:' || ${table === "people" ? "id" : "person_id"}`,
      ).run();
    expect(await chatOf()).toMatchObject({ not_a_client: true, care_person: null });
    expect((await mark(false, id)).status).toBe(404);
    expect(await chatOf()).toMatchObject({ not_a_client: true });
  });

  it("lifts when they call, which makes them a lead by phone, new to us", async () => {
    await mark(true);
    const called = await request(
      care(),
      "/api/leads/call",
      {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Rohit Verma", mobile: WRITER.slice(3), channel: "direct" }),
      },
      queues(),
    );
    expect(await called.json()).toEqual({ person_id: (await writerOf())?.id, known: false });
    expect(await writerOf()).toMatchObject({ name: "Rohit Verma" });
    expect(await recordOf()).toMatchObject({ not_a_client: false, lead: { source: "phone" } });
  });
});
