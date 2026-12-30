// A technician working today's job, for the tests of what the job sheet and the
// consumables ask of the technician app (docs/decisions/0087-consumables-and-stock.md).
// NOW is Monday 21 September 2026, 12 noon in India; the job is at 13:00. Every
// name and number is made up.

import { env } from "cloudflare:workers";
import type { Settings } from "../../src/config/settings.ts";
import type { Dependencies } from "../../src/dependencies.ts";
import type { App } from "../../src/http/context.ts";
import { openTechnicianSession } from "../../src/domain/dispatch/technicians.ts";
import { askSignOff, signOffInApp } from "../../src/domain/field/sign-offs.ts";
import { appFor, fakeDependencies, fakeQueue, NOW, request, type TestDependencies } from "./helpers.ts";

export const PERSON = "11111111-1111-4111-8111-111111111111";
export const JOB = "22222222-2222-4222-8222-222222222221";
/** Imran and Sameer, made up. */
export const IMRAN = "33333333-3333-4333-8333-333333333331";
export const SAMEER = "33333333-3333-4333-8333-333333333332";

/** About 90 m from the client's door: inside the geofence. */
const AT_THE_DOOR = { lat: 28.3988, lng: 77.07 };

export interface Working {
  readonly tech: App;
  readonly ops: App;
  readonly deps: TestDependencies;
  /** A GET from the technician's phone. */
  readonly get: (path: string) => Promise<Response>;
  /** A write from the technician's phone, under the event ID its outbox gave it. */
  readonly post: (path: string, body: unknown, eventId: string) => Promise<Response>;
  /** A change from the technician's phone, made with signal. */
  readonly patch: (path: string, body: unknown) => Promise<Response>;
  /** A removal from the technician's phone, made with signal. */
  readonly remove: (path: string) => Promise<Response>;
  /** A write from the console. */
  readonly opsPost: (path: string, body?: unknown, method?: "POST" | "PATCH" | "DELETE") => Promise<Response>;
  /** A read from the console. */
  readonly opsGet: (path: string) => Promise<Response>;
  /** Checks in, starts, and sends the steps before the one named; a one visit's piece follows the before photos. */
  readonly workTo: (step: "piece" | "checklist" | "consumables" | "outcome") => Promise<void>;
}

/** The client signs off the fit the technician asked them to, every check ticked. */
export async function clientSignsOff(appointmentId: string): Promise<void> {
  await askSignOff(env.DB, { appointmentId, technicianId: IMRAN, eventId: `ask-${appointmentId}`, now: NOW });
  await signOffInApp(env.DB, {
    appointmentId,
    personId: PERSON,
    guaranteeDays: 14,
    result: "signed",
    checks: { hairline: true, blend: true, secure: true },
    now: NOW,
  });
}

/**
 * Imran, their phone signed in, and today's service visit to Rohit, ready to work, with any vendor and setting a test
 * gives.
 */
export async function working(
  type = "service",
  vendors: Partial<Dependencies> = {},
  settings: Partial<Settings> = {},
): Promise<Working> {
  const deps = fakeDependencies(vendors);
  const tech = appFor("local", deps, settings, "tech");
  const ops = appFor("local", deps, settings, "ops");
  const at = NOW.toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO technicians (id, fsm_id, name, initials, active, zone, mobile_e164, updated_at)
       VALUES (?1, ?1, 'Imran Qureshi', 'IQ', 1, 'Gurgaon', '+919810000009', ?3),
              (?2, ?2, 'Sameer Bhatt', 'SB', 1, 'Gurgaon', '+919810000008', ?3)`,
    ).bind(IMRAN, SAMEER, at),
    env.DB.prepare(
      `INSERT INTO people (id, created_at, mobile_e164, name)
       VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')`,
    ).bind(PERSON, at),
    env.DB.prepare(
      `INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode, lat, lng, geocoded_at)
       VALUES ('addr-1', ?1, ?2, 'House 7', 'Sector 65', 'Gurgaon', '122018', 28.398, 77.07, ?2)`,
    ).bind(PERSON, at),
    env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, status, window_start, window_end, technician_id,
         service_city, service_pincode, synced_at)
       VALUES (?1, ?1, ?2, ?3, 'scheduled', '2026-09-21T07:30:00.000Z', '2026-09-21T09:00:00.000Z', ?4, 'Gurgaon',
         '122018', ?5)`,
    ).bind(JOB, PERSON, type, IMRAN, at),
  ]);

  const cookie = `mm_tech=${await openTechnicianSession(env.DB, {
    technicianId: IMRAN,
    deviceId: "phone-abc-123",
    label: "Chrome on Android",
    now: NOW,
  })}`;
  const bindings = { MESSAGE_QUEUE: fakeQueue() } as unknown as Partial<Env>;
  const get = (path: string) => request(tech, path, { headers: { Cookie: cookie } }, bindings);
  const post = (path: string, body: unknown, eventId: string) =>
    request(
      tech,
      path,
      {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: "https://maneman.test",
          // As the app sends it: with a body alone.
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          "X-Client-Event-Id": eventId,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      bindings,
    );
  const patch = (path: string, body: unknown) =>
    request(
      tech,
      path,
      {
        method: "PATCH",
        headers: { Cookie: cookie, Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      bindings,
    );
  const remove = (path: string) =>
    request(tech, path, { method: "DELETE", headers: { Cookie: cookie, Origin: "https://maneman.test" } }, bindings);
  const opsPost = (path: string, body?: unknown, method: "POST" | "PATCH" | "DELETE" = "POST") =>
    request(
      ops,
      path,
      {
        method,
        // As the console sends one: a call with no body names no type for it.
        ...(body === undefined
          ? { headers: { Origin: "https://maneman.test" } }
          : {
              headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }),
      },
      bindings,
    );

  const opsGet = (path: string) => request(ops, path, { headers: { Origin: "https://maneman.test" } }, bindings);

  const workTo = async (step: "piece" | "checklist" | "consumables" | "outcome") => {
    await post(`/api/tech/jobs/${JOB}/checkin`, AT_THE_DOOR, "event-checkin-01");
    await post(`/api/tech/jobs/${JOB}/start`, undefined, "event-start-01");
    await post(`/api/tech/jobs/${JOB}/photos`, { phase: "before" }, "event-photos-01");
    if (step === "piece" || step === "checklist") return;
    await post(`/api/tech/jobs/${JOB}/checklist`, { done: [] }, "event-checklist-01");
    if (step === "consumables") return;
    // A consultation uses nothing from the kit, and takes no photographs after.
    if (type === "consultation") return;
    await post(`/api/tech/jobs/${JOB}/consumables`, { items: [], short_reason: "other" }, "event-consumables-01");
    await post(`/api/tech/jobs/${JOB}/photos`, { phase: "after" }, "event-afterphotos-01");
    // A fit closes done once the client has signed it off (docs/decisions/0254-client-signs-off-the-fit.md).
    if (type === "first_fit" || type === "replacement") await clientSignsOff(JOB);
  };

  return { tech, ops, deps, get, post, patch, remove, opsPost, opsGet, workTo };
}

export interface PiecesHeld {
  readonly units: readonly { code: string; lot_code: string | null; expires_on: string | null }[];
  readonly unlabelled: number;
}

/** What a place holds of one hair system or tool, as the console's Labels reads it. */
export async function piecesHeld(ops: Working["ops"], place: string, code: string): Promise<PiecesHeld> {
  const answer = await request(ops, `/api/stock/units?place_id=${place}`);
  const { items } = await answer.json<{ items: (PiecesHeld & { consumable_code: string })[] }>();
  return items.find((each) => each.consumable_code === code) ?? { units: [], unlabelled: 0 };
}
