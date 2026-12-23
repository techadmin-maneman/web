// What follows a service of another brand's hair patch (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md):
// the next service offered, reminded of and, days past due, an At-risk task, as for a client we fitted; and their first
// hair patch from us in the place of a replacement, once theirs falls due. NOW is Monday 21 September 2026,
// 12 noon in India; a service is 30 days after the last. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { composeNextServiceReminder } from "../../../src/domain/visits/next-visit.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { aGenericFirstFit, keepUpVisits } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { remindOfNextService } from "../flows/timed-pass.ts";
import { client, IMRAN, SANA, technician, visit } from "./client-booking-fixtures.ts";

/** 6 pm in India that day, when the evening's reminders begin. */
const EVENING = new Date("2026-09-21T12:30:00Z");

interface Home {
  prompt: { kind: string; type?: string; due_on?: string } | null;
  booking: { types: string[]; next: { type: string; tier: string | null; due_on: string; date: string } | null };
}

let app: App;
let who: { id: string; cookie: string };

const ask = (path: string, body?: object) =>
  request(app, path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Cookie: who.cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const home = async () => (await ask("/api/me")).json<Home>();

async function serviced(startsAt: string, status = "completed"): Promise<string> {
  const id = await visit(who.id, "service", status, startsAt, IMRAN);
  await env.DB.prepare("UPDATE appointments SET tier = 'own_patch' WHERE id = ?1").bind(id).run();
  return id;
}

/** Their own hair patch on record, due to be replaced in the month. */
const wears = (endsMonth: string | null) =>
  writeRow(
    "current_patches",
    { id: "cp", person_id: who.id, kind: "silk", ends_month: endsMonth, recorded_at: "2026-06-01T06:30:00.000Z" },
    {},
  );

const atRisk = async (): Promise<{ id: string; detail: string | null }[]> => {
  await keepUpVisits();
  const ops = appFor("local", fakeDependencies(), {}, "ops");
  const board = await (
    await request(ops, "/api/tasks")
  ).json<{ groups: { group: string; tasks: { id: string; detail: string | null }[] }[] }>();
  return board.groups.find(({ group }) => group === "at_risk_client")?.tasks ?? [];
};

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANA, "Sana Mirza", "SM");
  await aGenericFirstFit();
  await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
  who = await client(true, { withoutAddress: false });
  await env.DB.prepare("DELETE FROM appointments WHERE person_id = ?1").bind(who.id).run();
  await writeRow(
    "consents",
    { id: "c1", person_id: who.id, purpose: "whatsapp_visits", granted: 1, created_at: NOW.toISOString() },
    { notice_version: "whatsapp-visits-v1" },
  );
});

describe("the next service of their own hair patch", () => {
  it("is offered a month after the last, though they had a demo before it", async () => {
    await visit(who.id, "consultation", "completed", "2026-08-01T06:30:00.000Z", IMRAN);
    await serviced("2026-09-10T06:30:00.000Z");
    const offered = await home();
    expect(offered.booking.next).toMatchObject({ type: "service", tier: "own_patch", due_on: "2026-10-10" });
    expect(offered.prompt).toMatchObject({ kind: "next_visit", type: "service" });
    // A demo since is followed by the fit, as anyone's is.
    await visit(who.id, "consultation", "completed", "2026-09-15T06:30:00.000Z", IMRAN);
    expect((await home()).booking.next).toMatchObject({ type: "first_fit" });
  });

  it("is reminded of on WhatsApp a week before, once, and not with one booked", async () => {
    const last = await serviced("2026-08-29T06:30:00.000Z");
    expect(await composeNextServiceReminder(env.DB, last, who.id, EVENING)).toEqual({
      template: "next_visit_due_v1",
      params: [expect.any(String), "service visit", "Mon 28 Sep"],
      hindi: { 2: "सर्विस अपॉइंटमेंट", 3: "सोम 28 सितंबर" },
    });
    expect(await remindOfNextService(EVENING, NEXT_VISIT_DAYS)).toHaveLength(1);
    expect(await remindOfNextService(EVENING, NEXT_VISIT_DAYS)).toEqual([]);
    await serviced("2026-09-27T06:30:00.000Z", "scheduled");
    expect(await composeNextServiceReminder(env.DB, last, who.id, EVENING)).toEqual({ skip: "a visit is booked" });
  });

  it("is an At-risk task seven days past due, until the next is booked", async () => {
    const last = await serviced("2026-08-15T06:30:00.000Z");
    expect((await atRisk()).map(({ id }) => id)).toEqual([last]);
    await serviced("2026-09-27T06:30:00.000Z", "scheduled");
    expect(await atRisk()).toEqual([]);
  });

  it("follows every later service as it did the first", async () => {
    await serviced("2026-07-10T06:30:00.000Z");
    await serviced("2026-08-10T06:30:00.000Z");
    const last = await serviced("2026-08-29T06:30:00.000Z");
    expect((await home()).booking.next).toMatchObject({ type: "service", tier: "own_patch", due_on: "2026-09-28" });
    expect(await remindOfNextService(EVENING, NEXT_VISIT_DAYS)).toHaveLength(1);
    expect(await env.DB.prepare("SELECT subject_id FROM outbound_messages").first("subject_id")).toBe(last);
    expect(await atRisk()).toEqual([]);
  });
});

describe("their own hair patch due to be replaced", () => {
  it("is a first fit, offered, reminded of and held as a replacement of ours would be", async () => {
    await wears("2026-09");
    const last = await serviced("2026-08-29T06:30:00.000Z");
    const due = await home();
    expect(due.booking.types).toEqual(["first_fit", "consultation", "service"]);
    expect(due.booking.next).toMatchObject({ type: "first_fit", due_on: "2026-09-01", date: "2026-09-22" });
    expect(due.prompt).toMatchObject({ kind: "next_visit", type: "first_fit", due_on: "2026-09-01" });
    expect(await composeNextServiceReminder(env.DB, last, who.id, EVENING)).toMatchObject({
      params: [expect.any(String), "replacement", "Mon 28 Sep"],
    });
    const body = { type: "first_fit", tier: due.booking.next?.tier, date: "2026-09-23", window: "morning" };
    const held = await ask("/api/holds", body);
    expect(held.status).toBe(201);
    expect(await held.json()).toMatchObject({ service: { name: "First fit", tier: "standard" } });
  });

  it("is priced as they book it, its parts beneath, though no consultation was done", async () => {
    await wears("2026-09");
    await serviced("2026-08-29T06:30:00.000Z");
    const me = await (
      await ask("/api/me")
    ).json<{
      booking: {
        services: { type: string; price: { amount: number }; parts: { hair_system: { amount: number } } | null }[];
      };
    }>();
    const fit = me.booking.services.find(({ type }) => type === "first_fit");
    expect(fit?.price.amount).toBeGreaterThan(0);
    expect(fit?.parts?.hair_system.amount).toBeGreaterThan(0);
  });

  it("may be booked from the month it falls due, once that is in reach, and not before", async () => {
    await wears("2026-10");
    await serviced("2026-09-18T06:30:00.000Z");
    const inReach = await home();
    expect(inReach.booking.types).toContain("first_fit");
    const days = await (
      await ask("/api/availability?type=first_fit&tier=standard")
    ).json<{ days: { date: string }[] }>();
    expect(days.days[0]?.date).toBe("2026-10-01");
    await env.DB.prepare("UPDATE current_patches SET ends_month = '2027-06'").run();
    const far = await home();
    expect(far.booking.types).not.toContain("first_fit");
    expect(far.booking.next).toMatchObject({ type: "service" });
  });

  it("is no first fit for a lead whose own we have not serviced, nor with one booked", async () => {
    await wears("2026-09");
    expect((await home()).booking.types).toEqual(["consultation", "service"]);
    await serviced("2026-09-10T06:30:00.000Z");
    await visit(who.id, "first_fit", "scheduled", "2026-09-28T06:30:00.000Z", IMRAN);
    const booked = await home();
    expect(booked.booking).toMatchObject({ next: null });
    expect(booked.booking.types).not.toContain("first_fit");
  });

  it("is ours from then on: the fitted client's services, and no own-patch one", async () => {
    await wears("2026-08");
    await serviced("2026-08-01T06:30:00.000Z");
    await visit(who.id, "first_fit", "completed", "2026-09-01T06:30:00.000Z", SANA);
    const { booking } = await home();
    expect(booking.next).toMatchObject({ type: "service", due_on: "2026-10-01" });
    expect(booking.next?.tier).not.toBe("own_patch");
    expect(booking.types).not.toContain("first_fit");
  });
});
