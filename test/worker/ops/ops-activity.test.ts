// The audit log as the console's Activity page reads it (src/routes/ops/activity.ts): newest first, each person named
// as the console knows them, a client's whole record in one timeline, and a page at a time. Every name, number and ID
// is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { auditStatement, type AuditEntry } from "../../../src/domain/platform/audit.ts";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

const CLIENT = "0d1e2f30-0000-4000-8000-000000000001";
const OTHER_CLIENT = "0d1e2f30-0000-4000-8000-000000000002";
const VISIT = "0a1b2c3d-0000-4000-8000-000000000001";
const IMRAN = "t-imran";

function opsAs(email: string): App {
  const access = { verify: () => Promise.resolve({ ok: true as const, identity: { kind: "staff" as const, email } }) };
  return appFor("local", fakeDependencies({ access, now: () => NOW }), {}, "ops");
}

interface Entry {
  id: number;
  at: string;
  actor: { kind: string; id: string; name: string | null };
  action: string;
  subject: { kind: string; id: string; label: string | null } | null;
  detail: Record<string, unknown> | null;
}

const READER = "owner@maneman.in";

/** A page of the log, less the entry each reading writes of itself, as every ops call does. */
async function read(query = ""): Promise<{ entries: Entry[]; next_cursor: string | null }> {
  const answer = await request(opsAs(READER), `/api/activity${query}`);
  expect(answer.status).toBe(200);
  const page = await answer.json<{ entries: Entry[]; next_cursor: string | null }>();
  return { ...page, entries: page.entries.filter((entry) => entry.actor.id !== READER) };
}

/** The log as the test writes it, each entry a minute after the one before, from 09:00 on 21 September in India. */
async function logged(entries: readonly Omit<AuditEntry, "requestId">[]): Promise<void> {
  const start = Date.parse("2026-09-21T03:30:00.000Z");
  await env.DB.batch(
    entries.map((entry, index) =>
      auditStatement(env.DB, { ...entry, requestId: null }, new Date(start + index * 60_000)),
    ),
  );
}

const staff = (id: string) => ({ kind: "staff" as const, id });

/** Entries one request wrote, in order, a moment apart. */
async function oneRequest(requestId: string, entries: readonly Omit<AuditEntry, "requestId">[]): Promise<void> {
  const start = Date.parse("2026-09-21T03:30:00.000Z");
  await env.DB.batch(
    entries.map((entry, index) => auditStatement(env.DB, { ...entry, requestId }, new Date(start + index * 100))),
  );
}

beforeEach(async () => {
  await markDatabase();
  await env.DB.prepare(
    `INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?3, '+919810000001', 'Rohit Malhotra'),
       (?2, ?3, '+919810000002', 'Kabir Suri')`,
  )
    .bind(CLIENT, OTHER_CLIENT, NOW.toISOString())
    .run();
  await env.DB.prepare(
    "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES (?1, ?1, 'Imran Qureshi', 'IQ', 1, ?2)",
  )
    .bind(IMRAN, NOW.toISOString())
    .run();
  await env.DB.prepare(
    `INSERT INTO appointments (id, fsm_id, person_id, type, status, window_start, window_end, technician_id, synced_at)
     VALUES (?1, ?1, ?2, 'service', 'scheduled', '2026-09-25T03:30:00.000Z', '2026-09-25T06:30:00.000Z', ?3, ?4)`,
  )
    .bind(VISIT, CLIENT, IMRAN, NOW.toISOString())
    .run();
});

describe("the activity log", () => {
  it("lists who did what, on which record, newest first, naming each person the console knows", async () => {
    await logged([
      { surface: "client", actor: { kind: "client", id: CLIENT }, action: "client.call" },
      { surface: "tech", actor: { kind: "technician", id: IMRAN }, action: "tech.call" },
      {
        surface: "ops",
        actor: staff("care@maneman.in"),
        action: "visit.cancel",
        subject: { kind: "appointment", id: VISIT },
      },
    ]);

    const { entries, next_cursor } = await read();

    expect(entries.map((entry) => [entry.actor, entry.action, entry.subject])).toEqual([
      [
        { kind: "staff", id: "care@maneman.in", name: null },
        "visit.cancel",
        { kind: "appointment", id: VISIT, label: "Rohit Malhotra" },
      ],
      [{ kind: "technician", id: IMRAN, name: "Imran Qureshi" }, "tech.call", null],
      [{ kind: "client", id: CLIENT, name: "Rohit Malhotra" }, "client.call", null],
    ]);
    expect(next_cursor).toBeNull();
  });

  it("gives one client's whole record: what they did, and what was done to them and their visits", async () => {
    await logged([
      { surface: "client", actor: { kind: "client", id: CLIENT }, action: "consent.switch" },
      { surface: "client", actor: { kind: "client", id: OTHER_CLIENT }, action: "consent.switch" },
      { surface: "ops", actor: staff("care@maneman.in"), action: "ops.call", subject: { kind: "person", id: CLIENT } },
      {
        surface: "ops",
        actor: staff("care@maneman.in"),
        action: "visit.cancel",
        subject: { kind: "appointment", id: VISIT },
      },
      {
        surface: "ops",
        actor: staff("care@maneman.in"),
        action: "ops.call",
        subject: { kind: "person", id: OTHER_CLIENT },
      },
    ]);

    const { entries } = await read(`?person=${CLIENT}`);

    expect(entries.map((entry) => entry.action)).toEqual(["visit.cancel", "ops.call", "consent.switch"]);
  });

  it("narrows to one person's actions, one kind of action, one visit, and the India days asked for", async () => {
    await logged([
      { surface: "ops", actor: staff("care@maneman.in"), action: "price.set" },
      { surface: "ops", actor: staff("lead@maneman.in"), action: "price.set" },
      {
        surface: "ops",
        actor: staff("lead@maneman.in"),
        action: "visit.cancel",
        subject: { kind: "appointment", id: VISIT },
      },
    ]);

    expect((await read("?actor=lead@maneman.in")).entries).toHaveLength(2);
    expect((await read("?action=price.set")).entries).toHaveLength(2);
    expect((await read(`?visit=${VISIT}`)).entries.map((entry) => entry.action)).toEqual(["visit.cancel"]);
    expect((await read("?from=2026-09-21&to=2026-09-21")).entries).toHaveLength(3);
    expect((await read("?from=2026-09-22")).entries).toHaveLength(0);
  });

  it("names no erased client, only their ID", async () => {
    await logged([{ surface: "client", actor: { kind: "client", id: CLIENT }, action: "deletion.request" }]);
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(CLIENT, NOW.toISOString()).run();

    expect((await read()).entries[0]?.actor).toEqual({ kind: "client", id: CLIENT, name: null });
  });

  // A minute of browsing filled the first screen with the pages opened.
  it("shows what changed, and the pages opened and searches only when asked for them", async () => {
    await logged([
      {
        surface: "ops",
        actor: staff("care@maneman.in"),
        action: "ops.call",
        detail: { method: "GET", route: "/api/clients/{id}", path: `/api/clients/${CLIENT}` },
      },
      {
        surface: "ops",
        actor: staff("care@maneman.in"),
        action: "ops.call",
        detail: { method: "POST", route: "/api/clients/find", path: "/api/clients/find" },
      },
      {
        surface: "ops",
        actor: staff("care@maneman.in"),
        action: "ops.call",
        detail: { method: "POST", route: "/api/visits/{id}/cancel", path: `/api/visits/${VISIT}/cancel` },
      },
    ]);
    expect((await read()).entries.map((entry) => entry.detail?.method)).toEqual(["POST"]);
    expect((await read("?reads=include")).entries.map((entry) => entry.detail?.method)).toEqual([
      "POST",
      "POST",
      "GET",
    ]);
  });

  it("lists asking what a change would do only with the pages opened: it changed nothing", async () => {
    const cancel = { method: "POST", route: "/api/visits/{id}/cancel", path: `/api/visits/${VISIT}/cancel` };
    await logged([
      { surface: "ops", actor: staff("care@maneman.in"), action: "ops.call", detail: { ...cancel, asks: true } },
    ]);
    expect((await read()).entries).toEqual([]);
    expect((await read("?reads=include")).entries.map((entry) => entry.detail?.asks)).toEqual([true]);
  });

  it("lists a change once: the call its own action stands for is left out", async () => {
    const at = new Date("2026-09-21T03:30:00.000Z");
    const care = staff("care@maneman.in");
    await env.DB.batch([
      auditStatement(
        env.DB,
        {
          surface: "ops",
          actor: care,
          action: "ops.call",
          detail: { method: "POST", route: "/api/visits/{id}/cancel", path: `/api/visits/${VISIT}/cancel` },
          requestId: null,
        },
        at,
      ),
      auditStatement(
        env.DB,
        {
          surface: "ops",
          actor: care,
          action: "visit.cancel",
          subject: { kind: "appointment", id: VISIT },
          requestId: null,
        },
        new Date(at.getTime() + 400),
      ),
    ]);
    expect((await read()).entries.map((entry) => entry.action)).toEqual(["visit.cancel"]);
  });

  it("says a change the API refused was refused, and never lists the refusal on its own", async () => {
    const care = staff("care@maneman.in");
    const call = { method: "POST", route: "/api/visits/{id}/upi-payment", path: `/api/visits/${VISIT}/upi-payment` };
    await oneRequest("req-refused", [
      { surface: "ops", actor: care, action: "ops.call", detail: call },
      { surface: "ops", actor: care, action: "call.refused", detail: { status: "409", code: "reference_used" } },
    ]);
    const [entry, ...more] = (await read()).entries;
    expect(more).toEqual([]);
    expect(entry).toMatchObject({ action: "ops.call", detail: { refused: { status: "409", code: "reference_used" } } });
  });

  it("lists a count once, by the count its items were counted in", async () => {
    const care = staff("care@maneman.in");
    await oneRequest("req-count", [
      {
        surface: "ops",
        actor: care,
        action: "ops.call",
        detail: { method: "POST", route: "/api/count-tasks/{id}/counts" },
      },
      { surface: "ops", actor: care, action: "count_task.count", subject: { kind: "count_task", id: "ct-1" } },
      { surface: "ops", actor: care, action: "stock.count", subject: { kind: "consumable", id: "solvent" } },
    ]);
    expect((await read()).entries.map((entry) => entry.action)).toEqual(["count_task.count"]);
  });

  // Records read "Item hs_mane_", "Setting change_n": cut codes, where the item and the setting have names.
  it("names an item by its name and a setting by its title", async () => {
    const care = staff("care@maneman.in");
    await env.DB.prepare(
      "INSERT OR IGNORE INTO consumables (code, name, unit, unit_cost, created_at, updated_at) VALUES ('solvent', 'Solvent', 'ml', 5, ?1, ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    await logged([
      { surface: "ops", actor: care, action: "consumable.change", subject: { kind: "consumable", id: "solvent" } },
      {
        surface: "ops",
        actor: care,
        action: "setting.change",
        subject: { kind: "setting", id: "change_notice_hours" },
      },
    ]);
    const labels = (await read()).entries.map((entry) => entry.subject?.label);
    expect(labels).toEqual(["Free to move or cancel until", "Solvent"]);
  });

  it("names a partner, a discount code, a job sheet's list, a service, a hair system's price and a late fee", async () => {
    const admin = staff("admin@maneman.in");
    const at = NOW.toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO referral_channels (id, name, code, friend_visits, valid_days, commission, created_by, created_at)
         VALUES ('rc-1', 'Looks Salon', 'LOOKS', 2, 365, 150000, 'admin@maneman.in', ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
           once_per_client, batch_id, created_by, created_at)
         VALUES ('dc-1', 'WELCOME', 'amount', 10000, 0, 1, 0, 0, NULL, 'admin@maneman.in', ?1),
           ('dc-2', 'K7M2P9', 'amount', 10000, 0, 1, 0, 1, 'batch-1', 'admin@maneman.in', ?1),
           ('dc-3', 'K7M2PA', 'amount', 10000, 0, 1, 0, 1, 'batch-1', 'admin@maneman.in', ?1)`,
      ).bind(at),
      env.DB.prepare(
        "INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at) VALUES ('hs-1', 'Classic 7x9', 'piece', 1200000, ?1, ?1)",
      ).bind(at),
    ]);
    const made = (kind: string, id: string) => ({
      surface: "ops" as const,
      actor: admin,
      action: "price.set" as const,
      subject: { kind, id },
    });
    await logged([
      { ...made("referral_channel", "rc-1"), action: "channel.change" },
      { ...made("discount_code", "dc-1"), action: "discount_code.make" },
      { ...made("discount_code", "batch-1"), action: "discount_code.make" },
      { ...made("job_sheet", "checklist/first_fit"), action: "job_sheet.set" },
      { ...made("job_sheet", "partial_reasons"), action: "job_sheet.set" },
      { ...made("service", "service/standard"), action: "standard_cost.set" },
      made("price", "hair_system/hs-1"),
      made("price", "late_fee_replacement/standard"),
    ]);
    const labels = (await read()).entries.map((entry) => entry.subject?.label);
    expect(labels).toEqual([
      "Late fee on a replacement",
      "Classic 7x9",
      "Service visit",
      "Partial reasons",
      "First fit checklist",
      "K7M2P9 and 1 more",
      "WELCOME",
      "Looks Salon",
    ]);
  });

  it("names a deleted discount code and a deleted campaign link by what their entries kept", async () => {
    const admin = staff("admin@maneman.in");
    await logged([
      {
        surface: "ops",
        actor: admin,
        action: "discount_code.delete",
        subject: { kind: "discount_code", id: "dc-gone" },
        detail: { code: "P9BG9ZEC" },
      },
      {
        surface: "ops",
        actor: admin,
        action: "campaign_link.delete",
        subject: { kind: "campaign_link", id: "cl-gone" },
        detail: { slug: "m3m-heights", name: "M3M Heights", visits: 5 },
      },
    ]);
    expect((await read()).entries.map((entry) => entry.subject?.label)).toEqual(["M3M Heights", "P9BG9ZEC"]);
  });

  it("leaves out the links a technician's phone asks for to upload photographs to", async () => {
    await logged([
      {
        surface: "tech",
        actor: { kind: "technician", id: IMRAN },
        action: "tech.call",
        detail: {
          method: "POST",
          route: "/api/tech/jobs/{id}/photos/upload-url",
          path: "/api/tech/jobs/j-1/photos/upload-url",
        },
      },
    ]);
    expect((await read()).entries).toEqual([]);
  });

  it("writes that a change was refused under the request of the call", async () => {
    const refused = await request(opsAs("care@maneman.in"), `/api/visits/${VISIT}/upi-payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify({ utr: "412345678901" }),
    });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    const rows = await env.DB.prepare(
      "SELECT action, request_id, detail FROM audit_log WHERE actor = 'care@maneman.in' ORDER BY id",
    ).all<{
      action: string;
      request_id: string;
      detail: string;
    }>();
    expect(rows.results.map((row) => row.action)).toEqual(["ops.call", "call.refused"]);
    expect(rows.results[1]?.request_id).toBe(rows.results[0]?.request_id);
    expect(JSON.parse(rows.results[1]?.detail ?? "{}")).toMatchObject({ status: String(refused.status) });
  });

  it("is itself written to the log, under whoever read it", async () => {
    await request(opsAs(READER), "/api/activity?action=price.set");

    const reading = await env.DB.prepare("SELECT actor, detail FROM audit_log WHERE action = 'ops.call'").first();
    expect(reading).toEqual({
      actor: READER,
      detail: JSON.stringify({ method: "GET", route: "/api/activity", path: "/api/activity" }),
    });
  });

  it("gives fifty at a time, each page going on from the last", async () => {
    await logged(
      Array.from({ length: 55 }, () => ({
        surface: "ops" as const,
        actor: staff("care@maneman.in"),
        action: "price.set" as const,
      })),
    );

    const first = await read("?action=price.set");
    expect(first.entries).toHaveLength(50);
    expect(first.next_cursor).not.toBeNull();

    const second = await read(`?action=price.set&cursor=${first.next_cursor ?? ""}`);
    expect(second.entries).toHaveLength(5);
    expect(second.next_cursor).toBeNull();
    const ids = [...first.entries, ...second.entries].map((each) => each.id);
    expect(new Set(ids).size).toBe(55);

    // A cursor this list never gave is refused, not read as the first page.
    expect((await request(opsAs(READER), "/api/activity?cursor=bm90LWFuLWlk")).status).toBe(400);
  });
});
