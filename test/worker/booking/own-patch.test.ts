// The service of a patch we did not supply (docs/decisions/0406-service-your-own-patch.md): the one service visit a
// client we have not fitted is offered, which fits nobody, and the line they accept once before it. NOW is Monday 21
// September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { aHold } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { client, IMRAN, SANA, technician, visit } from "./client-booking-fixtures.ts";

const TOMORROW = "2026-09-22";
let app: App;

const asked = (who: { cookie: string }, path: string, body?: object) =>
  request(app, path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Cookie: who.cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

interface Home {
  own_patch: { accepted: boolean; changed: null } | null;
  prompt: { kind: string } | null;
  refers: boolean;
  booking: {
    types: string[];
    next: { type: string; tier: string | null } | null;
    services: { type: string; tier: string; name: string; minutes: number; price: { amount: number } }[];
  };
}
const homeOf = async (who: { cookie: string }) => (await asked(who, "/api/me")).json<Home>();
const servicesOf = (home: Home) => home.booking.services.filter((each) => each.type === "service");
const hold = (who: { cookie: string }, tier?: string) =>
  asked(who, "/api/holds", {
    type: "service",
    date: TOMORROW,
    window: "morning",
    ...(tier === undefined ? {} : { tier }),
  });

/** A service of their own patch, as booked or as closed. */
async function ownPatchVisit(personId: string, status: string, startsAt: string): Promise<string> {
  const id = await visit(personId, "service", status, startsAt, IMRAN);
  await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(id).run();
  return id;
}

beforeEach(async () => {
  await markDatabase();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANA, "Sana Mirza", "SM");
  // Priced from the day the migration ran, which is after these tests' noon.
  await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
});

describe("who is offered it", () => {
  it("is the one service visit a client we have not fitted is offered, beside what they may book today", async () => {
    const home = await homeOf(await client(true));
    expect(home.booking.types).toContain("first_fit");
    expect(servicesOf(home)).toEqual([
      expect.objectContaining({ tier: "own_patch", name: "Service, your own patch", minutes: 60 }),
    ]);
    expect(servicesOf(home)[0]?.price.amount).toBe(120_000);
  });

  it("is offered to nobody we have fitted, who book the others as before", async () => {
    const rohit = await client();
    expect(servicesOf(await homeOf(rohit)).map((each) => each.tier)).toEqual(["standard"]);
    expect((await hold(rohit, "own_patch")).status).toBe(422);
  });

  it("is what a service visit naming none is held as, at its own price, and no other is sold to them", async () => {
    const lead = await client(true);
    expect((await hold(lead, "standard")).status).toBe(422);
    const held = await hold(lead);
    expect(held.status).toBe(201);
    expect(await held.json()).toMatchObject({ service: { tier: "own_patch" }, price: { amount: 120_000 } });
  });

  it("is to come once at a time", async () => {
    const lead = await client(true);
    await ownPatchVisit(lead.id, "scheduled", "2026-09-25T06:30:00.000Z");
    expect((await homeOf(lead)).booking.types).not.toContain("service");
    expect((await hold(lead)).status).toBe(422);
  });

  it("is not sold again while a payment link ops sent for one is open", async () => {
    const lead = await client(true);
    const link = { person_id: lead.id, technician_id: IMRAN, pay_by_link: 1, amount: 120_000 };
    await aHold({ ...link, id: "on-a-link", tier: "own_patch" });
    expect((await homeOf(lead)).booking.types).not.toContain("service");
    expect((await hold(lead)).status).toBe(422);
    // Closed unpaid, its grace over, it holds nothing back.
    await env.DB.prepare("UPDATE slot_holds SET expires_at = '2026-09-01T00:00:00.000Z' WHERE id = 'on-a-link'").run();
    expect((await homeOf(lead)).booking.types).toContain("service");
  });
});

describe("once it is done", () => {
  it("makes nobody a fitted client: they are offered it again, and a first visit of ours", async () => {
    const lead = await client(true, { withoutAddress: false });
    await env.DB.prepare("DELETE FROM appointments WHERE person_id = ?1").bind(lead.id).run();
    await ownPatchVisit(lead.id, "completed", "2026-09-10T06:30:00.000Z");
    const home = await homeOf(lead);
    expect(home.booking.types).toEqual(expect.arrayContaining(["consultation", "service"]));
    expect(servicesOf(home).map((each) => each.tier)).toEqual(["own_patch"]);
    expect(home.refers).toBe(true);
  });

  it("offers the next on Home, but not while a payment link ops sent for one is open", async () => {
    const lead = await client(true, { withoutAddress: false });
    await env.DB.prepare("DELETE FROM appointments WHERE person_id = ?1").bind(lead.id).run();
    // Due today, so Home prompts for it.
    await ownPatchVisit(lead.id, "completed", "2026-08-21T06:30:00.000Z");
    const offered = await homeOf(lead);
    expect(offered.booking.next).toMatchObject({ type: "service", tier: "own_patch" });
    expect(offered.prompt).not.toBeNull();

    const link = { person_id: lead.id, technician_id: IMRAN, pay_by_link: 1, amount: 120_000 };
    await aHold({ ...link, id: "on-a-link", tier: "own_patch" });
    const waiting = await homeOf(lead);
    expect(waiting).toMatchObject({ prompt: null, booking: { next: null } });
    expect(servicesOf(waiting)).toEqual([]);

    await env.DB.prepare("UPDATE slot_holds SET expires_at = '2026-09-01T00:00:00.000Z' WHERE id = 'on-a-link'").run();
    expect(await homeOf(lead)).toMatchObject({ prompt: offered.prompt, booking: { next: offered.booking.next } });
  });
});

describe("the line they accept first", () => {
  it("is asked on Home while one is to come, and accepted once for all of them", async () => {
    const lead = await client(true);
    expect((await homeOf(lead)).own_patch).toBeNull();
    await ownPatchVisit(lead.id, "scheduled", "2026-09-25T06:30:00.000Z");
    expect((await homeOf(lead)).own_patch).toEqual({ accepted: false, changed: null });

    expect((await asked(lead, "/api/me/own-patch/accept?wording=2026-12-20", {})).status).toBe(204);
    expect((await homeOf(lead)).own_patch).toEqual({ accepted: true, changed: null });
    const first = await env.DB.prepare("SELECT accepted_at, terms_version FROM own_patch_acceptances").first();
    expect(first).toMatchObject({ terms_version: "2026-12-20" });
    app = appFor("local", fakeDependencies({ now: () => new Date("2026-09-21T09:00:00.000Z") }), {}, "client");
    expect((await asked(lead, "/api/me/own-patch/accept", {})).status).toBe(204);
    expect(await env.DB.prepare("SELECT accepted_at, terms_version FROM own_patch_acceptances").first()).toEqual(first);
  });

  it("keeps the first wording for an app that says none, and refuses one we never showed", async () => {
    const lead = await client(true);
    expect((await asked(lead, "/api/me/own-patch/accept?wording=2026-12-21", {})).status).toBe(400);
    const bare = { method: "POST", headers: { Origin: "https://maneman.test", Cookie: lead.cookie } };
    expect((await request(app, "/api/me/own-patch/accept", bare)).status).toBe(204);
    expect(await env.DB.prepare("SELECT terms_version FROM own_patch_acceptances").first("terms_version")).toBe(
      "2026-12-14",
    );
  });
});
