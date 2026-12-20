// A service of the visitor's own patch, booked from /book (docs/decisions/0406-service-your-own-patch.md): the one visit
// the site takes payment for. NOW is Monday 21 September 2026, noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { BOOKING_RULES } from "../../../src/policy/start-times.ts";
import { PAYMENT_LINKS } from "../../../src/policy/pay-by-link.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { noteFor } from "../../../src/providers/crm/zoho.ts";
import { syncLead } from "../../../src/queues/crm-sync.ts";
import type { Hold } from "../../../src/domain/booking/hold-slot.ts";
import { payLinkFor } from "../../../src/domain/booking/own-patch-from-form.ts";
import type { FormLinks, FormRequest } from "../../../src/domain/booking/public-booking.ts";
import type { ConsultationRequest } from "../../../src/domain/booking/public-consultation.ts";
import type { SiteVisit } from "../../../src/domain/booking/site-visit.ts";
import { asClient, signedIn } from "../clients.ts";
import { aHold, aTechnician, aVisit } from "../fixtures/index.ts";
import {
  captureLogs,
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  markDatabase,
  NOW,
  provedNumberCode,
  request,
} from "../helpers.ts";
import { log, recordingCrm } from "../vendors/crm-sync-fixtures.ts";
import { ADDRESS, pincode, post, site, VISITOR } from "./consultations-fixtures.ts";

const MORNING = "2026-09-23T04:00:00.000Z";
let proved = "";
let payments: StubPayments;
let messages = fakeQueue();

beforeEach(async () => {
  messages = fakeQueue();
  await markDatabase();
  await aTechnician({ id: "t1" });
  await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
  // Priced from the day the migration ran, which is after these tests' noon.
  await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
  proved = await provedNumberCode("+919810000002");
  payments = createStubPayments();
});

/** Asks for it: 23 September at 9:30 am unless `body` says otherwise. */
const ask = (body: object = {}, settings: object = {}) =>
  request(
    site(settings, { payments }),
    "/api/consultation",
    post({
      ...VISITOR,
      pincode: "122018",
      date: "2026-09-23",
      window: "morning",
      starts_at: MORNING,
      consent: true,
      terms: true,
      address: ADDRESS,
      number_code_id: proved,
      own_patch: true,
      ...body,
    }),
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: messages },
  );

interface Answer {
  readonly state: string;
  readonly pay_url: string;
  readonly starts_at: string;
  readonly one_visit: boolean;
  readonly consultation: { readonly date: string } | null;
}
const answerTo = async (...asked: Parameters<typeof ask>) => (await ask(...asked)).json<Answer>();
const rows = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
const heldLinks = () => rows("SELECT payment_link_url FROM slot_holds WHERE state = 'held'");
const told = () => rows<{ kind: string }>("SELECT kind FROM outbound_messages ORDER BY created_at, rowid");
/** Sets one of ops' rules. */
const setRule = (name: string, value: object) =>
  env.DB.prepare("INSERT INTO ops_settings (name, value, set_by, set_at) VALUES (?1, ?2, 'ops', ?3)")
    .bind(name, JSON.stringify(value), NOW.toISOString())
    .run();
/** Lets what is held go, its time with it, its person kept. */
const letGo = () =>
  env.DB.batch([env.DB.prepare("DELETE FROM slot_claims"), env.DB.prepare("UPDATE slot_holds SET state = 'released'")]);
type HoldRow = Parameters<typeof aHold>[0];
/** Another press's hold, written after the last though planned before it was there, with no link yet. */
async function holdAnother(changes: Partial<HoldRow>): Promise<void> {
  const [held] = await rows<HoldRow>("SELECT * FROM slot_holds ORDER BY rowid DESC LIMIT 1");
  if (held === undefined) throw new Error("no hold to press beside");
  const bare = { reference: "second", reference_number: 999_999, payment_link_url: null, payment_link_id: null };
  await aHold({ ...held, id: "another", ...bare, ...changes });
}
/** 12:30 pm the same day, clear of the morning's visit. */
const AFTERNOON = { starts_at: "2026-09-23T07:00:00.000Z", window: "afternoon" };
const person = async () => (await rows<{ id: string }>("SELECT id FROM people"))[0]?.id ?? "";

describe("a service of their own hair patch from the site", () => {
  it("holds the slot until its link closes, tells them of it, and books nothing before it is paid", async () => {
    const answer = await ask();
    expect(answer.status).toBe(201);
    const { state, pay_url, starts_at, one_visit } = await answer.json<Answer>();
    expect({ state, starts_at, one_visit }).toEqual({ state: "to_pay", starts_at: MORNING, one_visit: false });
    expect(
      await rows("SELECT type, tier, amount, pay_by_link, confirmed_at, payment_link_url FROM slot_holds"),
    ).toEqual([
      {
        ...{ type: "service", tier: "own_patch", amount: 120_000, pay_by_link: 1 },
        ...{ confirmed_at: null, payment_link_url: pay_url },
      },
    ]);
    expect(await rows("SELECT id FROM appointments")).toEqual([]);
    expect(await rows("SELECT id FROM leads")).toHaveLength(1);
    expect(payments.made.links).toEqual([expect.objectContaining({ amount: 120_000 })]);
    expect(await told()).toEqual([{ kind: "payment_link" }]);
    // On WhatsApp at once, as Razorpay's SMS is, not when the sweeper next passes.
    const [message] = await rows<{ id: string }>("SELECT id FROM outbound_messages");
    expect(messages.sent).toEqual([expect.objectContaining({ message_id: message?.id })]);
  });

  it("is booked once its link is paid", async () => {
    await ask();
    const [held] = await rows<{ id: string; link: string; reference: string }>(
      "SELECT id, payment_link_id AS link, reference FROM slot_holds",
    );
    if (held === undefined) throw new Error("no slot was held");
    const paid = { amount: 120_000, status: "paid", amount_paid: 120_000 };
    const payment = {
      ...{ id: "pay_1", entity: "payment", amount: 120_000, currency: "INR", status: "captured", method: "upi" },
      ...{ order_id: "order_1", contact: "+919810000002", notes: { hold_id: held.id, person_id: await person() } },
      created_at: Math.floor(NOW.getTime() / 1000) + 600,
    };
    const event = {
      ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
      payload: {
        payment_link: { entity: { id: held.link, reference_id: held.reference, ...paid } },
        payment: { entity: payment },
      },
    };
    const bindings = { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() };
    expect((await deliverRazorpay(event, { deps: fakeDependencies({ payments }), bindings })).status).toBe(200);
    expect(await rows("SELECT type, tier, status, window_start FROM appointments")).toEqual([
      { type: "service", tier: "own_patch", status: "scheduled", window_start: MORNING },
    ]);
    // And marks them as wearing their own.
    expect(
      await rows(
        "SELECT p.kind, p.recorded_from, p.replaced_at FROM current_patches p JOIN appointments a ON a.id = p.appointment_id",
      ),
    ).toEqual([{ kind: "not_known", recorded_from: "booking", replaced_at: null }]);
    // Asked for again, it is the visit they have.
    expect(await answerTo()).toMatchObject({
      ...{ state: "not_booked", reason: "consultation_exists" },
      consultation: { date: "2026-09-23", starts_at: MORNING },
    });
    expect(await rows("SELECT kind FROM outbound_messages WHERE kind = 'consultation_exists'")).toHaveLength(1);
  });

  it("gives the same link back for the same time, and lets it go for another", async () => {
    const first = await answerTo();
    expect(await answerTo()).toMatchObject({ state: "to_pay", pay_url: first.pay_url, starts_at: MORNING });
    expect(payments.made.links).toHaveLength(1);

    const other = await answerTo(AFTERNOON);
    expect(other.state).toBe("to_pay");
    expect(other.pay_url).not.toBe(first.pay_url);
    expect(payments.made.cancelledLinks).toHaveLength(1);
    expect(await rows("SELECT payment_link_url FROM slot_holds WHERE state = 'held'")).toEqual([
      { payment_link_url: other.pay_url },
    ]);
  });

  it("keeps the earlier link where Razorpay cannot say it is shut", async () => {
    const first = await answerTo();
    payments.cancelPaymentLink = () => Promise.reject(new Error("down"));
    payments.paymentLink = () => Promise.reject(new Error("down"));
    expect((await ask(AFTERNOON)).status).toBe(503);
    expect(await heldLinks()).toEqual([{ payment_link_url: first.pay_url }]);
  });

  // The earlier one was let go first, so a time gone meanwhile left them with neither.
  it("keeps the earlier one where the other time is taken", async () => {
    const first = await answerTo();
    // Too near their own visit for the one technician.
    expect((await ask({ starts_at: "2026-09-23T04:30:00.000Z" })).status).toBe(409);
    expect(await heldLinks()).toEqual([{ payment_link_url: first.pay_url }]);
    expect(payments.made.cancelledLinks).toEqual([]);
  });

  // Two presses at once each saw none held before it, and each sent a link.
  it.each([
    ["stands aside for one held a moment before it", null, { ok: false, code: "taken" }],
    ["takes the place of the one it was asked to", "first", { ok: true, state: "to_pay" }],
  ])("%s by another press of theirs", async (_what, replacing, answer) => {
    await ask();
    const [first] = await rows<{ id: string }>("SELECT id FROM slot_holds");
    await holdAnother({ id: "second" });
    const letGo: string[] = [];
    const links: FormLinks = {
      make: () => Promise.resolve({ url: "https://rzp.io/i/second" }),
      letGo: (holdId) => {
        letGo.push(holdId);
        return Promise.resolve("let_go");
      },
    };
    const form = { db: env.DB, now: NOW, links } as unknown as FormRequest;
    const hold = { id: "second", window: "morning", startsAt: new Date(MORNING) } as unknown as Hold;
    const closesAt = new Date("2026-09-22T06:30:00.000Z");
    const asked = { request: { plan: "own_patch", date: "2026-09-23", window: "morning" } as ConsultationRequest };
    const visit = { service: { type: "service", tier: "own_patch", minutes: 60 }, price: { amount: 120_000 } };
    const made = await payLinkFor(
      form,
      { hold, closesAt, earlier: replacing === null ? null : (first?.id ?? "") },
      { ...asked, personId: await person(), visit: visit as SiteVisit },
    );
    expect(made).toMatchObject(answer);
    expect(letGo).toEqual(replacing === null ? ["second"] : [first?.id]);
  });

  it("tells them where the visit goes when they correct the address and ask again", async () => {
    const first = await answerTo();
    expect(await answerTo()).toMatchObject({ pay_url: first.pay_url });
    expect(await told()).toEqual([{ kind: "payment_link" }]);
    expect(await answerTo({ address: { ...ADDRESS, flat: "Flat 1402" } })).toMatchObject({ pay_url: first.pay_url });
    expect(await told()).toEqual([{ kind: "payment_link" }, { kind: "address_on_account" }]);
  });

  it("says nothing of a link open, and leaves it, without a code that proved the number", async () => {
    const first = await answerTo();
    const other = await provedNumberCode("+919810000003");
    const stale = await provedNumberCode("+919810000002", new Date(NOW.getTime() - 31 * 60_000));
    for (const number_code_id of [undefined, other, stale]) {
      for (const time of [{}, AFTERNOON]) {
        const answer = await ask({ ...time, number_code_id });
        expect(answer.status).toBe(403);
        expect(JSON.stringify(await answer.json())).not.toContain(first.pay_url);
      }
    }
    expect(await heldLinks()).toEqual([{ payment_link_url: first.pay_url }]);
    expect([payments.made.cancelledLinks, await told()]).toEqual([[], [{ kind: "payment_link" }]]);
  });

  it("costs what their own city's does, where the visit goes", async () => {
    await ask();
    await letGo();
    await pincode("400050", "Bandra", "Mumbai", true);
    await env.DB.prepare(
      `INSERT INTO city_prices (item, tier, city, amount_ex_gst, gst_percent, amount_paise, valid_from)
       VALUES ('service', 'own_patch', 'Gurgaon', 200000, 18, 236000, '2026-09-01')`,
    ).run();
    expect((await ask({ pincode: "400050", address: { ...ADDRESS, pincode: "400050" } })).status).toBe(201);
    expect(payments.made.links.at(-1)).toMatchObject({ amount: 236_000 });
  });

  it.each([
    ["a first fit's", "type = 'first_fit', tier = 'standard'", "to_pay"],
    ["one paid a moment ago", "confirmed_at = created_at", "not_booked"],
    ["one of a window alone", "starts_at = NULL", "not_booked"],
  ])("takes no other link for its own: %s", async (_whose, as, state) => {
    await ask();
    await env.DB.prepare(`UPDATE slot_holds SET ${as}`).run();
    expect((await answerTo(AFTERNOON)).state).toBe(state);
    expect(payments.made.cancelledLinks).toEqual([]);
  });

  // "Book in the app", said to someone who had never opened it: their own hold was read as a service they had.
  it("asks them to try again where a press a moment ago is still making its link, or could not say it had", async () => {
    payments.createPaymentLink = () => Promise.reject(new Error("timeout"));
    payments.findPaymentLink = () => Promise.reject(new Error("down"));
    for (const time of [{}, {}, AFTERNOON]) {
      const answer = await ask(time);
      expect(answer.status).toBe(503);
      expect(await answer.json()).toMatchObject({ error: { code: "unavailable" } });
    }
    expect(await heldLinks()).toEqual([{ payment_link_url: null }]);
    expect(await told()).toEqual([]);
  });

  // The Worker stopped, or Razorpay never answered: the slot was held for a day with nothing to pay it by.
  describe("an earlier press that ended before its link was kept", () => {
    /** As one leaves its hold: asked for at 11:58 am, with Razorpay's link, if it made one, known to Razorpay alone. */
    const cutOff = () =>
      env.DB.prepare(
        `UPDATE slot_holds SET payment_link_id = NULL, payment_link_url = NULL, created_at = '2026-09-21T06:28:00.000Z'
         WHERE rowid = (SELECT MAX(rowid) FROM slot_holds)`,
      ).run();

    it("has its link cancelled, and its time held again", async () => {
      await ask();
      await cutOff();
      expect(await answerTo()).toMatchObject({ state: "to_pay", starts_at: MORNING });
      expect(await heldLinks()).toHaveLength(1);
      expect(payments.made.cancelledLinks).toHaveLength(1);
    });

    it("is kept where Razorpay cannot say whether it made one", async () => {
      await ask();
      await cutOff();
      payments.findPaymentLink = () => Promise.reject(new Error("down"));
      expect((await ask()).status).toBe(503);
      expect(await heldLinks()).toEqual([{ payment_link_url: null }]);
    });

    // Let go there, its link stayed open, and the next press made them a second to pay.
    it("keeps its time while Razorpay answers neither call, and the next press cancels the link it did make", async () => {
      const answering = { ...payments };
      payments.createPaymentLink = async (link) => {
        await answering.createPaymentLink(link);
        throw new Error("timeout");
      };
      payments.findPaymentLink = () => Promise.reject(new Error("down"));
      expect((await ask()).status).toBe(503);
      expect(await heldLinks()).toEqual([{ payment_link_url: null }]);
      expect(payments.made.cancelledLinks).toEqual([]);

      Object.assign(payments, answering);
      await env.DB.prepare("UPDATE slot_holds SET created_at = '2026-09-21T06:20:00.000Z'").run();
      expect(await answerTo(AFTERNOON)).toMatchObject({ state: "to_pay" });
      expect(payments.made.cancelledLinks).toHaveLength(1);
      expect(await heldLinks()).toHaveLength(1);
    });

    it("hides no older one whose link is open", async () => {
      const first = await answerTo();
      await env.DB.prepare("UPDATE slot_holds SET created_at = '2026-09-21T06:20:00.000Z'").run();
      await holdAnother({ starts_at: AFTERNOON.starts_at, window_label: "afternoon" });
      await cutOff();
      expect(await answerTo()).toMatchObject({ state: "to_pay", pay_url: first.pay_url });
      expect(await heldLinks()).toEqual([{ payment_link_url: first.pay_url }]);
    });
  });

  it.each([
    ["its few minutes' grace still running", "2026-09-21T06:29:00.000Z"],
    ["its grace over", "2026-09-21T06:00:00.000Z"],
  ])("makes another once the earlier one has closed, %s", async (_grace, closed) => {
    const first = await answerTo();
    await env.DB.prepare("UPDATE slot_holds SET expires_at = ?1").bind(closed).run();
    const again = await answerTo();
    expect(again.state).toBe("to_pay");
    expect(again.pay_url).not.toBe(first.pay_url);
  });

  it("is not booked for a client we fitted, who books in the app", async () => {
    await ask();
    await letGo();
    await aVisit({ id: "fit-1", person_id: await person(), type: "first_fit", status: "completed" });
    expect(await answerTo()).toMatchObject({ state: "not_booked", reason: "book_in_app" });
    expect(payments.made.links).toHaveLength(1);
  });

  it("lets the slot go where Razorpay made no link, the lead kept", async () => {
    payments.createPaymentLink = () => Promise.reject(new Error("down"));
    expect((await ask()).status).toBe(503);
    expect(await rows("SELECT id FROM slot_holds WHERE state <> 'released'")).toEqual([]);
    expect(await rows("SELECT id FROM leads")).toHaveLength(1);
  });

  it("takes neither a discount code nor one visit with it", async () => {
    for (const extra of [{ one_visit: true }, { discount_code: "WEDDNG25" }]) {
      const answer = await ask(extra);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { fields: ["own_patch"] } });
    }
  });

  it("is sold only while clients book and pay for themselves", async () => {
    for (const settings of [{ selfServeBooking: false }, { selfServeConsultations: false }]) {
      const answer = await ask({}, settings);
      expect([answer.status, await rows("SELECT id FROM slot_holds")]).toEqual([422, []]);
      expect(await rows("SELECT id FROM consultation_requests")).toEqual([]);
    }
  });
});

describe("whether its link still waits to be paid", () => {
  const asked = (hold: string) =>
    request(
      site({}, { payments }),
      `/api/availability/public?pincode=122018&plan=own_patch${hold === "" ? "" : `&hold=${hold}`}`,
    );
  const waits = async (hold: string) => (await (await asked(hold)).json<{ link_waits: boolean }>()).link_waits;
  const heldAs = async () => {
    const { hold_id } = await (await ask()).json<{ hold_id: string }>();
    return hold_id;
  };

  it("is said of the hold its booking answered with, unkept, and of no other", async () => {
    const hold = await heldAs();
    expect(await waits(hold)).toBe(true);
    expect((await asked(hold)).headers.get("Cache-Control")).toBe("no-store");
    expect(await waits(crypto.randomUUID())).toBe(false);
    expect(await waits("")).toBe(false);
    expect((await asked("")).headers.get("Cache-Control")).toBe("public, max-age=60");
    expect((await asked("not-a-hold")).status).toBe(400);
    // The same link, given back for the same time, is the same hold's.
    expect(await heldAs()).toBe(hold);
  });

  it.each([
    ["it is paid", "confirmed_at = created_at"],
    ["its order is, which the booking has not heard of yet", "razorpay_order_id = 'order_1'"],
    ["its link has closed", "expires_at = '2026-09-21T06:29:00.000Z'"],
    ["it is let go", "state = 'released'"],
    ["it has no link", "payment_link_url = NULL"],
    ["it is another service's", "tier = 'standard'"],
  ])("is no more once %s", async (_what, as) => {
    const hold = await heldAs();
    await env.DB.prepare(`UPDATE slot_holds SET ${as}`).run();
    expect(await waits(hold)).toBe(false);
  });
});

describe("what its lead asked for", () => {
  // It read only a consultation's holds, so the CRM had no plan and no time, or another visit's of the same day.
  it("is the service and its time, to the CRM", async () => {
    await ask();
    const [lead] = await rows<{ id: string }>("SELECT id FROM leads");
    const crm = recordingCrm();
    await syncLead(env.DB, fakeDependencies({ crm }), log, lead?.id ?? "");
    const [sent] = crm.calls;
    expect(sent?.lead).toMatchObject({ plan: "own_patch", askedWindow: "morning", askedStart: MORNING });
    expect(sent === undefined ? "" : noteFor(sent.lead).content).toContain(" Service of their own hair patch.");
  });

  it("is no consultation on Home, whose offer it leaves as it was", async () => {
    const logs = captureLogs();
    await ask();
    const home = await (await asClient(await signedIn(await person()), "/api/me")).json<{ consultation: unknown }>();
    expect(home.consultation).toBeNull();
    expect(logs.lines()).not.toContainEqual(expect.objectContaining({ event: "consultation_window_unknown" }));
  });
});

describe("the days it is offered", () => {
  interface Day {
    readonly date: string;
    readonly price: number | null;
    readonly windows: Readonly<Record<string, boolean>>;
    readonly starts: readonly { readonly time: string; readonly open: boolean }[];
  }
  const daysOf = async (plan: string, settings: object = {}): Promise<readonly Day[]> => {
    const asked = `/api/availability/public?pincode=122018&plan=${plan}`;
    return (await (await request(site(settings, { payments }), asked)).json<{ days: Day[] }>()).days;
  };
  const openOn = (day: Day | undefined) => day?.starts.filter((start) => start.open).map((start) => start.time) ?? [];

  it("says what each costs to book, and nothing of the visits nothing is paid for", async () => {
    const days = await daysOf("own_patch");
    expect(days).toHaveLength(14);
    expect(new Set(days.map((day) => day.price))).toEqual(new Set([120_000]));
    expect(new Set((await daysOf("consultation")).map((day) => day.price))).toEqual(new Set([null]));
  });

  // A start was offered, refused as it was booked, and offered again.
  it.each([
    ["today, where ops let visits be booked an hour ahead", { lead: 1 }, {}, "2026-09-21", "14:30"],
    ["any day, where its link closes a day before the visit", {}, { closes_before_hours: 24 }, "2026-09-22", "12:30"],
  ])("offers only what its link can still be paid before: %s", async (_when, rules, links, date, from) => {
    await setRule("booking_rules", { ...BOOKING_RULES, ...rules });
    await setRule("payment_links", { ...PAYMENT_LINKS, ...links });
    const day = (await daysOf("own_patch")).find((each) => each.date === date);
    const [first = ""] = openOn(day);
    expect(first).toBe(from);
    const startsAt = new Date(`${date}T${first}:00+05:30`).toISOString();
    expect(await answerTo({ date, window: "afternoon", starts_at: startsAt })).toMatchObject({
      state: "to_pay",
      starts_at: startsAt,
    });
    // One the consultation may be booked at, and this not.
    const sooner = (await daysOf("consultation")).find((each) => each.date === date);
    expect((openOn(sooner)[0] ?? "") < from).toBe(true);
  });

  it("shuts a window none of whose starts can be paid for in time", async () => {
    await setRule("payment_links", { ...PAYMENT_LINKS, closes_before_hours: 24 });
    const tomorrow = (await daysOf("own_patch")).find((each) => each.date === "2026-09-22");
    expect(tomorrow?.windows).toEqual({ morning: false, afternoon: true, evening: true });
  });

  it("offers no day while it cannot be paid for, and says no price", async () => {
    const days = await daysOf("own_patch", { selfServeBooking: false });
    expect(days.flatMap(openOn)).toEqual([]);
    expect(new Set(days.map((day) => day.price))).toEqual(new Set([null]));
  });

  it("is listed beside the others only where it is sold", async () => {
    const listed = async (settings: object = {}) => {
      const asked = await request(site(settings, { payments }), "/api/pincodes/122018");
      return (await asked.json<{ own_patch_sold: boolean }>()).own_patch_sold;
    };
    expect(await listed()).toBe(true);
    expect(await listed({ selfServeBooking: false })).toBe(false);
    expect(await listed({ selfServeConsultations: false })).toBe(false);
    await env.DB.prepare("UPDATE price_book SET valid_from = '2027-01-01' WHERE tier = 'own_patch'").run();
    expect(await listed()).toBe(false);
  });
});
