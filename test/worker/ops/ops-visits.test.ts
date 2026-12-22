// Booking a visit from the console (src/routes/ops/visits.ts): every kind, for a client ops are talking to. A paid
// visit holds its slot while a Razorpay payment link is open and is booked once the link is paid; a free one, one a
// credit pays for, and a consultation and fit in one visit are booked at once. NOW is Monday 21 September 2026,
// 12 noon in India, so the first bookable day is Tuesday the 22nd. Every name, number and price is made up.

import { aGenericFirstFit, aHold, aLead, aPackage, aPerson, keepUpVisits } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { nameForBooking } from "../../../src/domain/clients/client-names.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { type PaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import {
  appFor,
  captureLogs,
  eraseByMobile,
  fakeDependencies,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import {
  IMRAN,
  SANDEEP,
  ROHIT,
  NATURAL,
  SERVICE_PRICE,
  WEDNESDAY,
  bindings,
  technician,
  visit,
  rohit,
  makeCode,
  holdOf,
  holdsCount,
} from "./ops-visits-fixtures.ts";

let payments: StubPayments;

/** What a test may change about the console: its payments and staging's handsets. */
interface Vendors {
  readonly payments?: PaymentsProvider;
  readonly allowlist?: string[];
}

const opsApp = (vendors: Vendors = {}) => {
  const deps = fakeDependencies({ payments: vendors.payments ?? payments });
  const allowlist = vendors.allowlist ?? LOCAL_SETTINGS.messaging.allowlist;
  const settings = { messaging: { ...LOCAL_SETTINGS.messaging, allowlist } };
  return appFor("local", deps, settings, "ops");
};

const book = (body: object, vendors: Vendors = {}) =>
  request(
    opsApp(vendors),
    "/api/visits",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    bindings(),
  );

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  payments = createStubPayments();
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANDEEP, "Sandeep Rawat", "SR");
  await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
});

describe("POST /api/visits: what is booked at once", () => {
  it("books a free consultation at once, and audits it", async () => {
    await rohit();
    const answer = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string } & Record<string, unknown>>();
    expect(body).toMatchObject({
      outcome: "booked",
      pays: "nothing",
      visit_id: expect.any(String) as string,
      link: null,
      date: WEDNESDAY,
      window: "morning",
      service: { tier: "standard", name: "Consultation", minutes: 60 },
      price: { amount: 0 },
    });
    const hold = await holdOf(body.hold_id);
    expect(hold).toMatchObject({ state: "booked", type: "consultation", pay_by_link: 0, booked_from: "ops" });
    expect(hold?.confirmed_at).toBe(NOW.toISOString());

    const audit = await env.DB.prepare("SELECT subject_id, detail FROM audit_log WHERE action = 'visit.book'").first<{
      subject_id: string;
      detail: string;
    }>();
    expect(audit?.subject_id).toBe(ROHIT);
    expect(JSON.parse(audit?.detail ?? "{}")).toEqual({
      hold_id: body.hold_id,
      kind: "consultation",
      tier: "standard",
      date: WEDNESDAY,
      window: "morning",
      pays: "nothing",
    });
  });

  it("takes the call a lead was owed off the board as booked, by whoever booked them", async () => {
    await rohit();
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(ROHIT).run();
    await aLead(ROHIT, { source: "form", created_at: new Date(NOW.getTime() - 5 * 60_000).toISOString() });
    const answer = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" });
    expect(answer.status).toBe(201);
    const exits = await env.DB.prepare("SELECT task_group, subject_id, how, closed_by FROM task_exits").all();
    expect(exits.results).toEqual([
      { task_group: "lead_to_contact", subject_id: ROHIT, how: "visit_booked", closed_by: "ops@localhost" },
    ]);
  });

  // Each written for Rohit and for another client; booking Rohit's consultation takes his alone off the board.
  const OWED = {
    lead_follow_up: async (person) => {
      const at = new Date(NOW.getTime() - 60 * 60_000).toISOString();
      const set = { why: "contact", set_by: "ops@localhost", set_at: "2026-09-18T06:30:00.000Z" };
      await writeRow("lead_follow_ups", { person_id: person, at, ...set }, {});
      return person;
    },
    consultation_request: async (person) => {
      const asked = { pincode: "122018", requested_date: WEDNESDAY, requested_window: "morning" };
      await writeRow("consultation_requests", { id: `cr-${person}`, person_id: person, ...asked, created_at: AT }, {});
      return `cr-${person}`;
    },
    // Last serviced 40 days ago, as recorded 60 days ago: the call it is due came up three days ago.
    patch_service_due: async (person) => {
      const serviced = { last_service_date: "2026-08-12", recorded_at: "2026-07-23T06:30:00.000Z" };
      await writeRow("current_patches", { id: `cp-${person}`, person_id: person, kind: "silk", ...serviced }, {});
      return `cp-${person}`;
    },
    first_fit_to_book: async (person) => {
      await visit(person, "consultation", "completed", "2026-09-01T06:30:00.000Z", IMRAN);
      await keepUpVisits();
      return person;
    },
  } satisfies Record<string, (person: string) => Promise<string>>;

  it.each(Object.entries(OWED))(
    "takes a client's %s off the board as booked, by whoever booked, and no one else's",
    async (group, owe) => {
      await rohit();
      const theirs = await owe(ROHIT);
      const other = await owe((await aPerson({ name: "Kabir Sood" })).id ?? "");
      const board = async () => {
        const tasks = await (
          await request(opsApp(), "/api/tasks")
        ).json<{ groups: { group: string; tasks: { id: string }[] }[] }>();
        return (
          tasks.groups
            .find((each) => each.group === group)
            ?.tasks.map(({ id }) => id)
            .sort() ?? []
        );
      };
      expect(await board()).toEqual([theirs, other].sort());

      const answer = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" });

      expect(answer.status).toBe(201);
      expect(await board()).toEqual([other]);
      const exits = await env.DB.prepare(
        "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
      ).all();
      expect(exits.results.filter((exit) => exit.task_group === group)).toEqual([
        { task_group: group, subject_id: theirs, person_id: ROHIT, how: "visit_booked", closed_by: "ops@localhost" },
      ]);
      expect(exits.results.filter((exit) => exit.person_id !== ROHIT)).toEqual([]);
    },
  );

  it("books with the technician ops chose, and refuses them in a window they are busy in", async () => {
    await rohit("fitted");
    const chosen = await book({
      client: ROHIT,
      kind: "service",
      date: WEDNESDAY,
      window: "morning",
      technician: SANDEEP,
    });
    const body = await chosen.json<{ hold_id: string; technician: object }>();
    expect(body.technician).toEqual({ id: SANDEEP, name: "Sandeep Rawat" });
    expect((await holdOf(body.hold_id))?.technician_id).toBe(SANDEEP);

    await visit(null, "service", "scheduled", "2026-09-23T06:30:00.000Z", IMRAN); // Wednesday, 12 noon
    const busy = await book({
      client: ROHIT,
      kind: "service",
      date: WEDNESDAY,
      window: "afternoon",
      technician: IMRAN,
    });
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ error: { code: "taken" } });
  });

  it("refuses a window nobody is free in, and holds nothing", async () => {
    await rohit();
    // A three-hour fit each from 9 am, which leaves no start in the morning.
    await visit(null, "first_fit", "scheduled", "2026-09-23T03:30:00.000Z", IMRAN);
    await visit(null, "first_fit", "scheduled", "2026-09-23T03:30:00.000Z", SANDEEP);
    const answer = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "taken" } });
    expect(await holdsCount()).toBe(0);
  });

  it("books a consultation and fit in one visit with nothing paid, under its own terms, the code waiting for the link", async () => {
    await rohit();
    await makeCode();
    const answer = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      one_visit: true,
      date: WEDNESDAY,
      window: "morning",
      code: "tenpc",
    });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string } & Record<string, unknown>>();
    expect(body).toMatchObject({ outcome: "booked", pays: "nothing", price: { amount: 0 } });
    // Held for the one visit's two hours.
    expect(await holdOf(body.hold_id)).toMatchObject({
      one_visit: 1,
      minutes: 120,
      amount: 0,
      no_show_charge: "nothing",
      tier: NATURAL.tier,
    });
    const use = await env.DB.prepare("SELECT amount_off FROM discount_code_uses WHERE hold_id = ?1")
      .bind(body.hold_id)
      .first();
    expect(use).toEqual({ amount_off: null });
  });

  it("refuses a one visit in the evening, or one that is not a first fit", async () => {
    await rohit();
    const evening = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      one_visit: true,
      date: WEDNESDAY,
      window: "evening",
    });
    expect(evening.status).toBe(400);
    expect(await evening.json()).toMatchObject({ error: { code: "invalid_request", fields: ["window"] } });
    const service = await book({ client: ROHIT, kind: "service", one_visit: true, date: WEDNESDAY, window: "morning" });
    expect(service.status).toBe(400);
    expect(await service.json()).toMatchObject({ error: { code: "invalid_request", fields: ["one_visit"] } });
  });

  it("books a fitted client's service visit on a credit at once", async () => {
    await rohit("fitted");
    await grantCredits(env.DB, { personId: ROHIT, visits: 1, source: "ops", sourceId: "goodwill", now: NOW }).run();
    const answer = await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string } & Record<string, unknown>>();
    expect(body).toMatchObject({ outcome: "booked", pays: "credit", link: null });
    expect(await holdOf(body.hold_id)).toMatchObject({ use_credit: 1, confirmed_at: NOW.toISOString() });
    expect(payments.made.links).toEqual([]);
  });

  it("fixes the technician ops chose at once, and leaves the engine's a draft until the evening before", async () => {
    await rohit("fitted");
    await grantCredits(env.DB, { personId: ROHIT, visits: 2, source: "ops", sourceId: "goodwill", now: NOW }).run();
    // The visit as written, and as the console was told it.
    const draftOf = async (answer: Response) => {
      const { visit_id, technician_draft } = await answer.json<{ visit_id: string; technician_draft: boolean }>();
      const row = await env.DB.prepare("SELECT technician_id, technician_draft FROM appointments WHERE id = ?1")
        .bind(visit_id)
        .first<{ technician_id: string; technician_draft: number }>();
      return { ...row, told: technician_draft };
    };
    const chosen = await book({
      client: ROHIT,
      kind: "service",
      date: WEDNESDAY,
      window: "morning",
      technician: SANDEEP,
    });
    expect(await draftOf(chosen)).toEqual({ technician_id: SANDEEP, technician_draft: 0, told: false });
    const engines = await book({ client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" });
    expect(await draftOf(engines)).toMatchObject({ technician_draft: 1, told: true });
  });
});

describe("POST /api/visits: the name a booking needs", () => {
  const nameless = () => env.DB.prepare("UPDATE people SET name = '', name_unproved = 1").run();
  const nameOf = () => env.DB.prepare("SELECT name, name_unproved FROM people").first();
  const named = async () =>
    (await env.DB.prepare("SELECT subject_id FROM audit_log WHERE action = 'client.named'").all()).results;

  it("refuses to book someone who has given no name until one is typed for them, which is then theirs", async () => {
    await rohit();
    await nameless();
    const asked = { client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" };
    const refused = await book(asked);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["name"] } });
    expect(await holdsCount()).toBe(0);
    expect((await book({ ...asked, name: "98100 00001" })).status).toBe(400);

    expect((await book({ ...asked, name: " Rohit Malhotra " })).status).toBe(201);
    expect(await nameOf()).toEqual({ name: "Rohit Malhotra", name_unproved: 0 });
    expect(await named()).toEqual([{ subject_id: ROHIT }]);
  });

  it("keeps nothing of a name typed for a booking that is refused, so the next one typed is theirs", async () => {
    await rohit("fitted");
    await nameless();
    const asked = { client: ROHIT, kind: "service", date: WEDNESDAY, window: "morning" };
    const noLink: PaymentsProvider = {
      ...payments,
      createPaymentLink: () => Promise.reject(new Error("Razorpay is away")),
      findPaymentLink: () => Promise.resolve(null),
    };
    expect((await book({ ...asked, name: "Rohti Malhtora" }, { payments: noLink })).status).toBe(503);
    await visit(null, "first_fit", "scheduled", "2026-09-23T03:30:00.000Z", IMRAN);
    await visit(null, "first_fit", "scheduled", "2026-09-23T03:30:00.000Z", SANDEEP);
    expect((await book({ ...asked, name: "Rohti Malhtora" })).status).toBe(409);
    expect(await nameOf()).toEqual({ name: "", name_unproved: 1 });
    expect(await named()).toEqual([]);

    expect((await book({ ...asked, window: "evening", name: "Rohit Malhotra" })).status).toBe(201);
    expect(await nameOf()).toEqual({ name: "Rohit Malhotra", name_unproved: 0 });
    expect(await named()).toEqual([{ subject_id: ROHIT }]);
    expect(payments.made.links.map(({ customer }) => customer.name)).toEqual(["Rohit Malhotra"]);
  });

  it("keeps a name only with a booking that stands: its slot confirmed, or its payment link made", async () => {
    await rohit();
    for (const stands of ["confirmed_at = created_at", "payment_link_id = 'plink_1'"]) {
      await nameless();
      const hold = crypto.randomUUID();
      await aHold({ id: hold, person_id: ROHIT, technician_id: IMRAN });
      const typed = { actor: { kind: "staff", id: "care@maneman.test" }, requestId: "r-1", now: NOW } as const;
      const name = await nameForBooking(env.DB, { ...typed, personId: ROHIT, name: "Rohit Malhotra" });
      if (name === null || name === "missing") throw new Error("nobody's name was asked for");
      await env.DB.batch(name.keptWith(hold));
      expect(await nameOf()).toEqual({ name: "", name_unproved: 1 });

      await env.DB.prepare(`UPDATE slot_holds SET ${stands} WHERE id = ?1`).bind(hold).run();
      await env.DB.batch(name.keptWith(hold));
      expect(await nameOf()).toEqual({ name: "Rohit Malhotra", name_unproved: 0 });
      await env.DB.prepare("DELETE FROM slot_holds").run();
    }
  });

  it("keeps the name typed over one WhatsApp gave while staff were booking", async () => {
    await rohit();
    const asked = { client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning", name: "Rohit Malhotra" };
    await env.DB.prepare("UPDATE people SET name = 'RM', name_unproved = 1").run();
    expect((await book(asked)).status).toBe(201);
    expect(await nameOf()).toEqual({ name: "Rohit Malhotra", name_unproved: 0 });
    expect(await named()).toEqual([{ subject_id: ROHIT }]);
  });

  it("puts no name back on someone erased while their payment link was being made", async () => {
    await rohit("fitted");
    await nameless();
    const erasedMeanwhile: PaymentsProvider = {
      ...payments,
      createPaymentLink: async (link) => {
        await eraseByMobile(link.customer.contact);
        return payments.createPaymentLink(link);
      },
    };
    const asked = { client: ROHIT, kind: "service", date: WEDNESDAY, window: "morning", name: "Rohit Malhotra" };
    await book(asked, { payments: erasedMeanwhile });
    expect(payments.made.links).toHaveLength(1);
    expect(await nameOf()).toMatchObject({ name: "Erased" });
    expect(await named()).toEqual([]);
  });

  it("books under the name WhatsApp gave where none is typed", async () => {
    await rohit();
    await env.DB.prepare("UPDATE people SET name = 'RM', name_unproved = 1").run();
    expect((await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" })).status).toBe(201);
    expect(await nameOf()).toEqual({ name: "RM", name_unproved: 1 });
  });

  it("never renames someone who has a name", async () => {
    await rohit();
    await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning", name: "Somebody Else" });
    expect(await env.DB.prepare("SELECT name FROM people").first()).toEqual({ name: "Rohit Malhotra" });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'client.named'").first("n")).toBe(
      0,
    );
  });
});

describe("POST /api/visits: what is refused", () => {
  it("refuses a second first fit while one is still to come", async () => {
    await rohit("consulted");
    await visit(ROHIT, "first_fit", "scheduled", "2026-09-28T03:30:00.000Z", IMRAN);
    const answer = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      date: WEDNESDAY,
      window: "morning",
    });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "already_booked" } });
  });

  it("refuses a second first fit while the link for the first is still open, and sends no second link", async () => {
    await rohit("consulted");
    const first = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      date: WEDNESDAY,
      window: "morning",
    });
    expect(await first.json()).toMatchObject({ outcome: "awaiting_payment" });
    const second = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      date: "2026-09-25",
      window: "morning",
    });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: "already_booked" } });
    expect(payments.made.links).toHaveLength(1);
    expect(await holdsCount()).toBe(1);
  });

  it("books a first fit again once the first link has closed unpaid", async () => {
    await rohit("consulted");
    await book({ client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: WEDNESDAY, window: "morning" });
    await env.DB.prepare("UPDATE slot_holds SET expires_at = ?1, grace_seconds = 0").bind(NOW.toISOString()).run();
    const again = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      date: "2026-09-25",
      window: "morning",
    });
    expect(again.status).toBe(201);
  });

  it("refuses a client it does not have, and one who has been erased", async () => {
    const unknown = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" });
    expect(unknown.status).toBe(404);
    await rohit();
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(ROHIT, NOW.toISOString()).run();
    const erased = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" });
    expect(erased.status).toBe(404);
  });

  it("refuses a first fit on a day the console offers no hair system, and a day that cannot be booked", async () => {
    await rohit("consulted");
    await env.DB.prepare("UPDATE services SET retired_date = '2026-01-01' WHERE kind = 'first_fit'").run();
    const noProduct = await book({ client: ROHIT, kind: "first_fit", date: WEDNESDAY, window: "morning" });
    expect(noProduct.status).toBe(422);
    expect(await noProduct.json()).toMatchObject({ error: { code: "no_product" } });

    const today = await book({ client: ROHIT, kind: "service", date: "2026-09-21", window: "evening" });
    expect(today.status).toBe(422);
    expect(await today.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("refuses a first fit for a client with no hair profile, which says what to fit", async () => {
    await rohit("new");
    const answer = await book({ client: ROHIT, kind: "first_fit", date: WEDNESDAY, window: "morning" });
    expect(answer.status).toBe(422);
    expect(await answer.json()).toMatchObject({ error: { code: "no_profile" } });
    // Said by the windows too, so the console says it as soon as First fit is chosen.
    const windows = await request(opsApp(), `/api/visits/availability?client=${ROHIT}&kind=first_fit`);
    expect(await windows.json()).toMatchObject({ needs_profile: true });
  });
});

describe("GET /api/visits/availability", () => {
  const look = (query: string) => request(opsApp(), `/api/visits/availability?${query}`);

  it("offers each window's free technicians, the one who took the client's last visit only alone, with how it is paid", async () => {
    // Imran fitted Rohit, so they do not take Rohit's next visit (docs/decisions/0111), unless nobody else is free
    // (docs/decisions/0117-a-technician-takes-visits-in-their-own-city.md).
    await rohit("fitted");
    await visit(null, "service", "scheduled", "2026-09-22T03:30:00.000Z", SANDEEP); // Tuesday, 9 am
    const answer = await look(`client=${ROHIT}&kind=service`);
    expect(answer.status).toBe(200);
    const body = await answer.json<{
      services: object[];
      pays: string;
      days: { date: string; windows: { window: string; technicians: { id: string }[] }[] }[];
    }>();
    expect(body.services).toEqual([
      {
        tier: "standard",
        name: "Service visit",
        minutes: 90,
        price: { amount_ex_gst: SERVICE_PRICE, amount: SERVICE_PRICE, gst_percent: 0 },
      },
    ]);
    expect(body.pays).toBe("link");
    expect(body.days).toHaveLength(14);
    expect(body.days[0]?.date).toBe("2026-09-22");
    const tuesday = body.days[0]?.windows.map((each) => [each.window, each.technicians.map((one) => one.id)]);
    // Sandeep's 9 am visit leaves him the morning from 11, and Imran alone the starts before it.
    expect(tuesday).toEqual([
      ["morning", [IMRAN, SANDEEP]],
      ["afternoon", [SANDEEP]],
      ["evening", [SANDEEP]],
    ]);
  });

  it("offers a first fit as the hair systems the console sells, and a credit as how a service visit is paid", async () => {
    await rohit("fitted");
    await grantCredits(env.DB, { personId: ROHIT, visits: 2, source: "ops", sourceId: "goodwill", now: NOW }).run();
    const service = await (await look(`client=${ROHIT}&kind=service`)).json<{ pays: string; credits: number }>();
    expect(service).toMatchObject({ pays: "credit", credits: 2 });
    const fit = await (await look(`client=${ROHIT}&kind=first_fit`)).json<{ services: { tier: string }[] }>();
    expect(fit.services.map((each) => each.tier)).toContain(NATURAL.tier);
  });
});
