// What the site booking tests share (consultations*.test.ts, public-availability.test.ts): a visitor, the address
// they type, the site app and the pincodes it books at.

import { expect } from "vitest";
import { env } from "cloudflare:workers";
import type { Dependencies } from "../../../src/dependencies.ts";
import { appFor, fakeDependencies } from "../helpers.ts";

export const VISITOR = {
  name: "Karan Bhatia",
  mobile: "9810000002",
  loss_extent: "crown",
  turnstile_token: "token",
};

/** Where the consultation is, typed in full as the form takes it (ADR 0081). */
export const ADDRESS = {
  flat: "Flat 402",
  floor: "4",
  tower: "Tower C",
  line1: "Palm Grove Society",
  line2: null,
  landmark: "Opposite the park",
  locality: "Sector 65",
  city: "Gurgaon",
  pincode: "122018",
  access_notes: "Gate 2, visitor parking",
};

/** The key PostHog measures a proved number's owner under (src/http/usage-key.ts), which every booking answers with. */
export const PERSON_KEY: unknown = expect.stringMatching(/^[0-9a-f]{32}$/);

/** The questions a first booking asks, with the token they are answered with (booked-questions.test.ts). */
export const ALL_QUESTIONS = { token: expect.any(String) as unknown, stage: true, remedies: true, skin: true };

/** What a booking of 23 September's morning is answered. */
export const BOOKED_MORNING = {
  state: "booked",
  date: "2026-09-23",
  window: "morning",
  hours: { start: "09:00", end: "12:00" },
  // The morning's first start, the one a new number booking the window is given.
  starts_at: "2026-09-23T03:30:00.000Z",
  arrives_by: "2026-09-23T04:00:00.000Z",
  area: "Gurgaon South City II",
  credits: false,
  invite: "unknown",
  one_visit: false,
  pay_url: null,
  hold_id: null,
  discount_code: null,
  questions: ALL_QUESTIONS,
  person_key: PERSON_KEY,
};

export const site = (settings = {}, dependencies: Partial<Dependencies> = {}) =>
  appFor("local", fakeDependencies(dependencies), settings, "public");

export const post = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** A pincode whose area ops have named, unless `named` is false: its name is then still the post offices'. */
export async function pincode(pin: string, area: string, city: string, served: boolean, named = true) {
  await env.DB.prepare(
    `INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at, area_named_by)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
  )
    .bind(pin, area, city, served ? 1 : 0, served ? "2026-09-01T18:30:00.000Z" : null, named ? "ops@localhost" : null)
    .run();
}
