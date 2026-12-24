// The client app's visits and photographs, read from D1. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { appFor, d1TripsOf, fakeDependencies, markDatabase, NOW, phaseOneLead, request } from "../helpers.ts";
import { syntheticJpeg } from "../tryon-fixtures.ts";
import { MOBILE, NAMES, type Visit, booked, done, PHOTOS, utc, cookie, signIn } from "./client-visits-fixtures.ts";
import { aGenericFirstFit } from "../fixtures/index.ts";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";

/** The most round trips to D1 Home may wait on in turn. It waited on 17 when each read waited for the one before. */
const ME_TRIPS = 6;

/** Our IDs for the visits written so far in this test, by name. */
let ids: Record<string, string>;

/** Writes each visit not written yet, with its client, technician and photographs, and returns our IDs by name. */
async function seed(visits: Visit[]): Promise<Record<string, string>> {
  const at = NOW.toISOString();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO technicians (id, fsm_id, name, initials, active, updated_at)
     VALUES ('t-imran', 't-imran', 'Imran Khan', 'IK', 1, ?1)`,
  )
    .bind(at)
    .run();
  for (const visit of visits) {
    if (ids[visit.name] !== undefined) continue;
    const id = crypto.randomUUID();
    ids[visit.name] = id;
    const closed = visit.status === "completed" || visit.status === "terminated";
    const minutes =
      visit.startedAt !== null && visit.endedAt !== null
        ? (Date.parse(visit.endedAt) - Date.parse(visit.startedAt)) / 60_000
        : null;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO people (id, created_at, mobile_e164, name) SELECT ?1, ?2, ?3, ?4
         WHERE NOT EXISTS (SELECT 1 FROM people WHERE mobile_e164 = ?3)`,
      ).bind(crypto.randomUUID(), at, visit.mobile, NAMES[visit.mobile] ?? null),
      env.DB.prepare(
        `INSERT INTO appointments (id, fsm_id, person_id, type, tier, window_start, window_end, technician_id, status,
           service_city, service_pincode, synced_at, first_seen_at)
         SELECT ?1, ?1, id, ?2, ?3, ?4, ?5, 't-imran', ?6, 'Gurgaon', '122018', ?7, ?7 FROM people
         WHERE mobile_e164 = ?8`,
      ).bind(
        id,
        visit.type,
        visit.type === "consultation" ? null : "standard",
        utc(visit.start),
        utc(visit.end),
        visit.status,
        at,
        visit.mobile,
      ),
      ...(closed
        ? [
            env.DB.prepare(
              `INSERT INTO visit_outcomes (id, appointment_id, started_at, ended_at, duration_minutes, outcome, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
            ).bind(
              crypto.randomUUID(),
              id,
              utc(visit.startedAt),
              utc(visit.endedAt),
              minutes,
              visit.status === "completed" ? "done" : "partial",
              at,
            ),
          ]
        : []),
    ]);
    for (const [phase, angle, width, height] of PHOTOS[visit.name] ?? []) {
      const key = `visits/${id}/${phase}-${angle}.jpg`;
      const bytes = syntheticJpeg(width, height);
      await env.CLIENT_PHOTOS.put(key, bytes);
      const set = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES (?1, ?2, ?3, ?4)").bind(
          set,
          id,
          phase,
          at,
        ),
        env.DB.prepare(
          `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, width, height, taken_at, created_at)
           VALUES (?1, ?2, ?3, ?4, 'image/jpeg', ?5, ?6, ?7, ?8, ?9)`,
        ).bind(crypto.randomUUID(), set, angle, key, bytes.byteLength, width, height, utc(visit.startedAt) ?? at, at),
      ]);
    }
  }
  return ids;
}

let client: App;

const get = (path: string, withCookie = true) =>
  request(client, path, { headers: withCookie ? { Cookie: cookie } : {} });

beforeEach(async () => {
  client = appFor("local", fakeDependencies(), {}, "client");
  ids = {};
  await markDatabase();
});

// Home's one prompt, in its order (src/policy/home-prompt.ts): an address to give while something is
// booked, then the next service due and not booked, then an invoice just issued, which is also a line of its own
// beneath whichever prompt leads, then a replacement falling due within reach.
describe("GET /api/me's prompt and invoice line", () => {
  const personId = async () =>
    (await env.DB.prepare("SELECT id FROM people WHERE mobile_e164 = ?1").bind(MOBILE).first<{ id: string }>())?.id ??
    "";
  const giveAddress = async () =>
    env.DB.prepare(
      `INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode)
       VALUES (?1, ?2, ?3, 'House 12', 'Sector 65', 'Gurgaon', '122018')`,
    )
      .bind(crypto.randomUUID(), await personId(), NOW.toISOString())
      .run();
  const fitPiece = async (due: string) =>
    env.DB.prepare(
      `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, synced_at)
       VALUES (?1, ?1, ?2, 'MM-STD-4417-B', '2026-09-10', ?3, ?4)`,
    )
      .bind(crypto.randomUUID(), await personId(), due, NOW.toISOString())
      .run();
  const issueInvoice = async (appointmentId: string, daysAgo: number) =>
    env.DB.prepare("UPDATE appointments SET books_invoice_id = 'stub-1', invoice_issued_at = ?1 WHERE id = ?2")
      .bind(new Date(NOW.getTime() - daysAgo * 24 * 60 * 60 * 1000).toISOString(), appointmentId)
      .run();
  const home = async () => (await get("/api/me")).json<{ prompt: unknown; invoice: unknown }>();
  const prompt = async () => (await home()).prompt;

  it("asks for an address first, where a visit is booked and none is given", async () => {
    await seed([done("ap-done", "2026-09-10"), booked("ap-next")]);
    await signIn();
    await fitPiece("2026-10-05");
    expect(await prompt()).toEqual({ kind: "address" });
  });

  it("then offers the next service, due a month after the last visit, in its window, while nothing is booked", async () => {
    await seed([done("ap-done", "2026-09-10")]);
    await signIn();
    await giveAddress();
    await fitPiece("2027-03-09");
    expect(await prompt()).toEqual({
      kind: "next_visit",
      type: "service",
      tier: "standard",
      due_on: "2026-10-10",
      date: "2026-10-10",
      window: "morning",
      replacement_bookable: false,
    });
  });

  it("offers the replacement beside the next service only once the piece's month is within reach", async () => {
    await seed([done("ap-done", "2026-09-10")]);
    await signIn();
    await giveAddress();
    // The service falls due on 10 October and the piece in November, inside the 45 days a visit may be booked ahead.
    await fitPiece("2026-11-03");
    expect(await prompt()).toMatchObject({ kind: "next_visit", type: "service", replacement_bookable: true });
  });

  it("says nothing of a replacement whose month is past the booking horizon", async () => {
    await seed([done("ap-done", "2026-09-10"), booked("ap-next")]);
    await signIn();
    await giveAddress();
    // March is past the 45 days a visit may be booked ahead: nothing to say about it yet.
    await fitPiece("2027-03-09");
    expect(await home()).toMatchObject({ prompt: null, invoice: null });
  });

  it("offers to book the replacement once its month is within reach, and never while one is booked", async () => {
    await seed([done("ap-done", "2026-09-10"), booked("ap-next")]);
    // A replacement is a new hair system: the standard package sells one (ADR 0348).
    await aGenericFirstFit();
    await signIn();
    await giveAddress();
    await fitPiece("2026-10-05");
    // A service visit is booked, and October is within the 45 days a visit may be booked ahead.
    expect(await prompt()).toEqual({ kind: "replacement_due", month: "2026-10", tier: "standard" });

    // The replacement is booked: Home's card shows it, and the prompt no longer offers a second.
    await seed([
      done("ap-done", "2026-09-10"),
      booked("ap-next"),
      booked("ap-replacement", {
        type: "replacement",
        start: "2026-10-05T10:00:00+05:30",
        end: "2026-10-05T12:15:00+05:30",
      }),
    ]);
    expect(await prompt()).toBeNull();
  });

  it("says a first fit left partly done is being rebooked, and offers none to pay for", async () => {
    await seed([
      done("ap-consulted", "2026-09-01", { type: "consultation" }),
      done("ap-fit", "2026-09-19", { type: "first_fit", status: "terminated" }),
    ]);
    await signIn();
    const me = await (await get("/api/me")).json<{ remake: unknown; booking: { next: unknown } }>();
    expect(me).toMatchObject({ remake: { type: "first_fit", why: "partial" }, booking: { next: null } });
  });

  // A recall the client must hear of leads Home whatever else is booked, until its replacement is.
  it("offers a recalled piece's free replacement even with a service booked", async () => {
    await seed([done("ap-done", "2026-09-10"), booked("ap-next")]);
    await signIn();
    await fitPiece("2027-03-01");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO consumables (code, name, unit, unit_cost, reorder_kit, created_at, updated_at)
         VALUES ('hs-1', 'Essential', 'piece', 1, 0, ?1, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        "INSERT INTO stock_lots (id, consumable_code, lot_code, received_at) VALUES ('lot-1', 'hs-1', 'BAD', ?1)",
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO recalls (id, number, lot_id, reason, raised_by, raised_at)
         VALUES ('recall-1', 1, 'lot-1', 'Shedding', 'ops@localhost', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        "INSERT INTO recall_pieces (recall_id, piece_id, due_before) SELECT 'recall-1', id, replacement_due_at FROM pieces",
      ),
    ]);
    const me = await (await get("/api/me")).json<{ remake: unknown; next_visit: unknown }>();
    expect(me.remake).toEqual({ type: "replacement", why: "recall" });
    expect(me.next_visit).not.toBeNull();
  });

  it("offers no replacement for a piece another has taken the place of", async () => {
    await seed([done("ap-done", "2026-09-10"), booked("ap-next")]);
    await signIn();
    await giveAddress();
    await fitPiece("2026-10-05");
    await env.DB.prepare("UPDATE pieces SET replaced_at = ?1").bind(NOW.toISOString()).run();
    expect(await prompt()).toBeNull();
  });

  it("leads with the next visit, and keeps the invoice as a second line for 14 days", async () => {
    const ids = await seed([done("ap-done", "2026-09-10")]);
    await signIn();
    await giveAddress();
    await issueInvoice(ids["ap-done"] ?? "", 10);
    const invoice = { visit_id: ids["ap-done"], date: "2026-09-10", type: "service" };
    // Fitted, nothing booked, and the invoice 10 days old: the next visit leads and the invoice is the second line.
    expect(await home()).toMatchObject({ prompt: { kind: "next_visit", type: "service" }, invoice });
    await issueInvoice(ids["ap-done"] ?? "", 15);
    expect(await home()).toMatchObject({ prompt: { kind: "next_visit" }, invoice: null });
  });

  it("holds the replacement back while an invoice is ready, then offers it", async () => {
    const ids = await seed([done("ap-done", "2026-09-10"), booked("ap-next")]);
    await signIn();
    await giveAddress();
    await fitPiece("2026-10-05");
    await issueInvoice(ids["ap-done"] ?? "", 3);
    expect(await home()).toEqual(
      expect.objectContaining({
        prompt: null,
        invoice: { visit_id: ids["ap-done"], date: "2026-09-10", type: "service" },
      }),
    );
    await issueInvoice(ids["ap-done"] ?? "", 15);
    expect(await home()).toMatchObject({ prompt: { kind: "replacement_due", month: "2026-10" }, invoice: null });
  });

  it("asks nothing of someone with nothing booked", async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p1', ?1, ?2, 'Rohit Malhotra')",
    )
      .bind(NOW.toISOString(), MOBILE)
      .run();
    await signIn();
    expect(await (await get("/api/me")).json()).toMatchObject({
      state: "nothing_booked",
      prompt: null,
      invoice: null,
    });
  });

  // Home says so where either cannot be read (apps/app/src/home/ReadFailed.tsx).
  it("says whether a held visit, or a custom order, waits to be paid for", async () => {
    await seed([done("ap-done", "2026-09-10")]);
    await signIn();
    const toPay = async () => {
      const me = await (
        await get("/api/me")
      ).json<{ first_fit_held: boolean; visit_held: boolean; custom_order_to_pay: boolean }>();
      return [me.first_fit_held, me.visit_held, me.custom_order_to_pay];
    };
    expect(await toPay()).toEqual([false, false, false]);

    const at = NOW.toISOString();
    const ends = new Date(NOW.getTime() + 3_600_000).toISOString();
    await env.DB.prepare(
      `INSERT INTO slot_holds (id, person_id, type, date, window_label, technician_id, start_unit, amount,
         amount_ex_gst, gst_percent, state, pay_by_link, payment_link_url, expires_at, created_at, updated_at)
       SELECT 'hold-1', p.id, 'service', '2026-10-01', 'morning', t.id, 0, 200000, 190476, 5, 'held', 1,
         'https://rzp.io/i/held', ?1, ?2, ?2
       FROM people p, technicians t WHERE p.mobile_e164 = ?3 LIMIT 1`,
    )
      .bind(ends, at, MOBILE)
      .run();
    expect(await toPay()).toEqual([false, true, false]);

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
         VALUES ('sup-1', 'Supplier', 'CN', 'USD', 30, 90, ?1, ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO custom_orders (id, number, person_id, product, base_width_in, base_length_in, colour, grey_percent,
           density_percent, supplier_id, supplier_price, amount, state, raised_by, raised_at, updated_at)
         SELECT 'co-1', 1, p.id, 'essential', 8, 10, '1B', 20, 100, 'sup-1', 12000, 4500000, 'awaiting_payment',
           'test', ?1, ?1
         FROM people p WHERE p.mobile_e164 = ?2`,
      ).bind(at, MOBILE),
      env.DB.prepare("UPDATE slot_holds SET confirmed_at = ?1 WHERE id = 'hold-1'").bind(at),
    ]);
    expect(await toPay()).toEqual([false, false, true]);
  });

  // The app waits on Home each time it opens, and each D1 read is a round trip to the database's region. The
  // reads that need nothing from each other go together, so Home waits on a few trips, not one for each read.
  it("waits on few round trips to D1, even with the replacement leading, the longest way through", async () => {
    await seed([done("ap-done", "2026-09-10"), booked("ap-next")]);
    await signIn();
    await giveAddress();
    await fitPiece("2026-10-05");

    const answer = await get("/api/me");

    expect((await answer.json<{ prompt: unknown }>()).prompt).toMatchObject({ kind: "replacement_due" });
    expect(d1TripsOf(answer)).toBeLessThanOrEqual(ME_TRIPS);
  });

  it("waits on as few for a lead whose booking from the site has no visit yet", async () => {
    await phaseOneLead(MOBILE);
    await signIn();

    const answer = await get("/api/me");

    expect((await answer.json<{ consultation: unknown }>()).consultation).not.toBeNull();
    expect(d1TripsOf(answer)).toBeLessThanOrEqual(ME_TRIPS);
  });
});

// The key the app measures a signed-in client under in PostHog (docs/posthog/DESIGN.md).
describe("GET /api/me's usage key", () => {
  it("puts the key on Home, and none once the client turns measurement off", async () => {
    await seed([booked("ap-next")]);
    await signIn();
    const key = async () => (await (await get("/api/me")).json<{ person_key: string | null }>()).person_key;
    expect(await key()).toMatch(/^[0-9a-f]{32}$/);

    const person = await env.DB.prepare("SELECT id FROM people WHERE mobile_e164 = ?1").bind(MOBILE).first("id");
    await recordUsageChoice(env.DB, {
      personId: String(person),
      measured: false,
      source: "app_profile",
      at: NOW,
    }).run();
    expect(await key()).toBeNull();
  });
});

describe("what was done on a visit", () => {
  it("is the checklist the technician ticked, in the job sheet's order", async () => {
    const ids = await seed([done("ap-done", "2026-09-10")]);
    await signIn();
    const visitId = ids["ap-done"] ?? "";
    await env.DB.prepare(
      "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('t-1', 'sr-t1', 'T', 'T', 1, ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    const event = (id: string, body: object, superseded = 0) =>
      env.DB.prepare(
        `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
           superseded, updated_at) VALUES (?1, ?2, ?1, 't-1', 'checklist', ?3, ?4, ?4, ?5, ?4)`,
      )
        .bind(id, visitId, JSON.stringify(body), NOW.toISOString(), superseded)
        .run();
    await event("e-refused", { done: ["piece_removed", "scalp_cleaned", "piece_cleaned"] }, 1);
    await event("e-1", { done: ["piece_refitted", "piece_removed"] });

    const visit = await (await get(`/api/visits/${visitId}`)).json<{ what_was_done: string[] | null }>();
    expect(visit.what_was_done).toEqual(["Hair patch removed", "Refitted"]);
  });

  it("is in the client's words ops gave the checklist, an item since taken off still named, one for the technician not", async () => {
    const ids = await seed([done("ap-done", "2026-09-10")]);
    await signIn();
    const visitId = ids["ap-done"] ?? "";
    await env.DB.prepare(
      "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('t-1', 'sr-t1', 'T', 'T', 1, ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    // Ops reworded two of the committed items, added two, and took one off (docs/decisions/0087-consumables-and-stock.md).
    const item = (code: string, client: string | null, position: number, retired: string | null) =>
      env.DB.prepare(
        `INSERT INTO checklist_items (visit_type, code, label, client_label, position, retired_at, set_by, set_at)
         VALUES ('service', ?1, ?1, ?2, ?3, ?4, 'ops@maneman.in', ?5)`,
      ).bind(code, client, position, retired, NOW.toISOString());
    await env.DB.batch([
      item("piece_removed", "Took the piece off", 0, null),
      item("scalp_massaged", "Scalp massaged", 1, null),
      item("adhesive_logged", null, 2, null),
      item("piece_refitted", "Put the piece back on", 3, null),
      item("scalp_cleaned", "Scalp cleaned", 4, NOW.toISOString()),
    ]);
    await env.DB.prepare(
      `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
         superseded, updated_at) VALUES ('e-1', ?1, 'e-1', 't-1', 'checklist', ?2, ?3, ?3, 0, ?3)`,
    )
      .bind(
        visitId,
        JSON.stringify({
          done: ["scalp_cleaned", "piece_refitted", "adhesive_logged", "scalp_massaged", "piece_removed"],
        }),
        NOW.toISOString(),
      )
      .run();

    const visit = await (await get(`/api/visits/${visitId}`)).json<{ what_was_done: string[] | null }>();
    expect(visit.what_was_done).toEqual([
      "Took the piece off",
      "Scalp massaged",
      "Put the piece back on",
      "Scalp cleaned",
    ]);
  });

  it("is null for a visit closed with no checklist recorded", async () => {
    const ids = await seed([done("ap-done", "2026-09-10")]);
    await signIn();
    const visit = await (await get(`/api/visits/${ids["ap-done"] ?? ""}`)).json<{ what_was_done: unknown }>();
    expect(visit.what_was_done).toBeNull();
  });
});
