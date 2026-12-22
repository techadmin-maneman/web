// A booking ops held on its payment link (src/domain/booking/held-bookings.ts), from the console: texted again, named
// where it stands in the way of another of its kind, let go, and shown to its client to pay. NOW is Monday 21 September
// 2026, 12 noon in India. Every name, number and price is made up.

import { aGenericFirstFit, aPackage } from "../fixtures/index.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { type PaymentsProvider } from "../../../src/providers/payments/index.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { appFor, captureLogs, fakeDependencies, LOCAL_SETTINGS, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, SANDEEP, ROHIT, NATURAL, bindings, technician, rohit, holdOf, visit } from "./ops-visits-fixtures.ts";
import { asClient, signedIn } from "../clients.ts";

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

// A booking held on its link that the client never saw: ops are told it was not texted, send it again or copy it, see
// it named when it stands in the way of another of its kind, and let it go (src/domain/booking/held-bookings.ts).
describe("a booking held on its payment link", () => {
  const firstFit = { client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: "2026-09-25", window: "morning" };
  const call = (path: string, method = "GET", vendors: Vendors = {}): Promise<Response> =>
    request(
      opsApp(vendors),
      path,
      { method, headers: { "Content-Type": "application/json", Origin: "https://maneman.test" } },
      bindings(),
    );

  it("says whether its link was texted, and texts it again only to a number messaging may text", async () => {
    await rohit("consulted");
    const offList = { allowlist: ["+919810000777"] };
    const answer = await book(firstFit, offList);
    const body = await answer.json<{ hold_id: string; link: { texted: boolean } }>();
    expect(body.link.texted).toBe(false);

    const notTexted = await call(`/api/holds/${body.hold_id}/send-link`, "POST", offList);
    expect(await notTexted.json()).toEqual({ outcome: "not_texted" });
    expect(payments.made.resent).toEqual([]);

    const sent = await call(`/api/holds/${body.hold_id}/send-link`, "POST");
    expect(await sent.json()).toEqual({ outcome: "resent" });
    expect(payments.made.resent).toHaveLength(1);
    // Who had it sent again is kept; a number messaging may not text sent nothing, so nothing is kept for it.
    const kept = await env.DB.prepare(
      "SELECT actor, subject_kind FROM audit_log WHERE action = 'booking.link_resend' AND subject_id = ?1",
    )
      .bind(body.hold_id)
      .all<{ actor: string; subject_kind: string }>();
    expect(kept.results).toEqual([{ actor: "ops@localhost", subject_kind: "hold" }]);
    // On WhatsApp too, when made and when sent again, under one token (docs/decisions/0300-payment-links-on-whatsapp.md).
    const whatsApp = await env.DB.prepare(
      `SELECT l.what, COUNT(m.id) AS sent FROM pay_links l JOIN outbound_messages m ON m.subject_id = l.id
       WHERE l.subject_kind = 'hold' AND l.subject_id = ?1 GROUP BY l.id`,
    )
      .bind(body.hold_id)
      .all<{ what: string; sent: number }>();
    expect(whatsApp.results.map((row) => row.sent)).toEqual([2]);
    expect(whatsApp.results[0]?.what).toMatch(/^first fit on /);
  });

  it("answers that the link was sent again even where the log cannot keep who sent it", async () => {
    await rohit("consulted");
    const body = await (await book(firstFit)).json<{ hold_id: string }>();
    await env.DB.exec(
      "CREATE TRIGGER no_resend_log BEFORE INSERT ON audit_log WHEN NEW.action = 'booking.link_resend' BEGIN SELECT RAISE(ABORT, 'log down'); END",
    );
    const logs = captureLogs();
    try {
      const sent = await call(`/api/holds/${body.hold_id}/send-link`, "POST");
      expect(sent.status).toBe(200);
      expect(await sent.json()).toEqual({ outcome: "resent" });
      expect(payments.made.resent).toHaveLength(1);
      expect(logs.lines()).toContainEqual(
        expect.objectContaining({ event: "audit_write_failed", action: "booking.link_resend" }),
      );
    } finally {
      await env.DB.exec("DROP TRIGGER no_resend_log");
    }
  });

  it("is named when it stands in the way of another of its kind, and let go, frees the way", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string; link: { url: string } }>();
    const refused = await book({ ...firstFit, date: "2026-09-26" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "already_booked" } });

    const inTheWay = await (
      await call(`/api/clients/${ROHIT}/held-bookings?kind=first_fit`)
    ).json<{ visit: unknown; held: { hold_id: string; url: string; type: string }[] }>();
    expect(inTheWay.visit).toBeNull();
    expect(inTheWay.held).toEqual([
      expect.objectContaining({ hold_id: first.hold_id, type: "first_fit", url: first.link.url }),
    ]);

    const letGo = await call(`/api/holds/${first.hold_id}/let-go`, "POST");
    expect(letGo.status).toBe(204);
    expect(payments.made.cancelledLinks).toHaveLength(1);
    expect((await holdOf(first.hold_id))?.state).toBe("released");
    const audited = await env.DB.prepare(
      "SELECT action, detail FROM audit_log WHERE action = 'booking.give_back' AND subject_id = ?1",
    )
      .bind(first.hold_id)
      .first<{ action: string; detail: string }>();
    expect(JSON.parse(audited?.detail ?? "{}")).toMatchObject({ reason: "let_go" });

    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST")).status).toBe(409);
    expect((await book({ ...firstFit, date: "2026-09-26" })).status).toBe(201);
  });

  it("stands in the way of a second service of a patch we did not supply, as the visit does once it is booked", async () => {
    await rohit("consulted");
    await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
    const service = { client: ROHIT, kind: "service", date: "2026-09-25", window: "morning" };
    const first = await (await book(service)).json<{ hold_id: string; service: { tier: string } }>();
    expect(first.service.tier).toBe("own_patch");
    const another = async () => {
      const refused = await book({ ...service, date: "2026-09-26" });
      expect([refused.status, await refused.json()]).toMatchObject([409, { error: { code: "already_booked" } }]);
      const way = await call(`/api/clients/${ROHIT}/held-bookings?kind=service`);
      return way.json<{ visit: { date: string } | null; held: { hold_id: string }[] }>();
    };
    expect(await another()).toMatchObject({ visit: null, held: [{ hold_id: first.hold_id }] });
    expect(payments.made.links).toHaveLength(1);

    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST")).status).toBe(204);
    const booked = await visit(ROHIT, "service", "scheduled", "2026-09-28T03:30:00.000Z", IMRAN);
    await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(booked).run();
    expect(await another()).toMatchObject({ visit: { kind: "service", date: "2026-09-28" }, held: [] });
    expect((await book({ ...service, kind: "first_fit", tier: NATURAL.tier })).status).toBe(201);
  });

  it("stands in the way of no other service of a client we have fitted", async () => {
    await rohit("fitted");
    const service = { client: ROHIT, kind: "service", date: "2026-09-25", window: "morning" };
    expect((await book(service)).status).toBe(201);
    expect((await book({ ...service, date: "2026-09-26" })).status).toBe(201);
  });

  it("is never let go once paid, while being booked, or while Razorpay will not cancel its link", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string }>();
    const letGo = (vendors: Vendors = {}) => call(`/api/holds/${first.hold_id}/let-go`, "POST", vendors);
    const leaseOf = () =>
      env.DB.prepare("SELECT booking_until FROM slot_holds WHERE id = ?1")
        .bind(first.hold_id)
        .first<string | null>("booking_until");

    // Razorpay will not cancel its link: it stays held, its link open, free to be let go again.
    const down: PaymentsProvider = {
      ...payments,
      cancelPaymentLink: () => Promise.reject(new ProviderError(503, "SERVER_ERROR", "down")),
    };
    expect((await letGo({ payments: down })).status).toBe(503);
    expect((await holdOf(first.hold_id))?.state).toBe("held");
    expect(await leaseOf()).toBeNull();

    // Another try is booking it.
    await env.DB.prepare("UPDATE slot_holds SET booking_until = ?2 WHERE id = ?1")
      .bind(first.hold_id, new Date(NOW.getTime() + 60_000).toISOString())
      .run();
    expect((await letGo()).status).toBe(409);
    await env.DB.prepare("UPDATE slot_holds SET booking_until = NULL WHERE id = ?1").bind(first.hold_id).run();

    // Paid: it is the booking's to book, never let go, and nothing is refunded.
    await env.DB.prepare("UPDATE slot_holds SET confirmed_at = ?2 WHERE id = ?1")
      .bind(first.hold_id, NOW.toISOString())
      .run();
    expect((await letGo()).status).toBe(409);
    expect(payments.made.cancelledLinks).toEqual([]);
    expect(payments.made.refunds).toEqual([]);
    expect((await holdOf(first.hold_id))?.state).toBe("held");
    // Ops see it once, as the first fit still to come that refuses another.
    const found = await (
      await call(`/api/clients/${ROHIT}/held-bookings?kind=first_fit`)
    ).json<{ visit: { kind: string; date: string } | null; held: unknown[] }>();
    expect(found.visit).toMatchObject({ kind: "first_fit", date: "2026-09-25" });
    expect(found.held).toEqual([]);
  });

  it("is let go where Razorpay will not cancel its link because it is cancelled already, and kept where it was paid", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string }>();
    const linkId = (await holdOf(first.hold_id))?.payment_link_id ?? "";
    // The cancel went through before, but its answer was lost: Razorpay now refuses to cancel it again.
    const refusing: PaymentsProvider = {
      ...payments,
      cancelPaymentLink: () => Promise.reject(new ProviderError(400, "BAD_REQUEST_ERROR", "already cancelled")),
    };
    payments.linksNow.set(linkId, { id: linkId, status: "paid", reference_id: null, order_id: "order_1" });
    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST", { payments: refusing })).status).toBe(409);
    expect((await holdOf(first.hold_id))?.state).toBe("held");

    payments.linksNow.set(linkId, { id: linkId, status: "cancelled", reference_id: null, order_id: null });
    expect((await call(`/api/holds/${first.hold_id}/let-go`, "POST", { payments: refusing })).status).toBe(204);
    expect((await holdOf(first.hold_id))?.state).toBe("released");
    expect(payments.made.refunds).toEqual([]);
  });

  it("names a consultation still to come as what refuses a one visit", async () => {
    await rohit("new");
    await visit(ROHIT, "consultation", "scheduled", "2026-09-25T04:30:00.000Z", IMRAN);
    const found = await (
      await call(`/api/clients/${ROHIT}/held-bookings?kind=first_fit&one_visit=true`)
    ).json<{ visit: { kind: string; date: string } | null }>();
    expect(found.visit).toMatchObject({ kind: "consultation", date: "2026-09-25" });
  });

  it("is shown to its client to pay, held until the hold's own end, and no longer once paid", async () => {
    await rohit("consulted");
    const first = await (await book(firstFit)).json<{ hold_id: string; link: { url: string } }>();
    const cookie = await signedIn(ROHIT);
    const mine = async () =>
      (await (await asClient(cookie, "/api/me/held-bookings")).json<{ held: Record<string, unknown>[] }>()).held;
    const firstFitHeld = async () =>
      (await (await asClient(cookie, "/api/me")).json<{ first_fit_held: boolean }>()).first_fit_held;
    expect(await firstFitHeld()).toBe(true);
    // Its own end, not the grace a late payment is given past it.
    const until = (await holdOf(first.hold_id))?.expires_at;
    expect(await mine()).toEqual([
      expect.objectContaining({ type: "first_fit", pay_url: first.link.url, open_until: until }),
    ]);
    await env.DB.prepare("UPDATE slot_holds SET confirmed_at = ?2 WHERE id = ?1")
      .bind(first.hold_id, NOW.toISOString())
      .run();
    expect(await mine()).toEqual([]);
    expect(await firstFitHeld()).toBe(false);
  });
});
