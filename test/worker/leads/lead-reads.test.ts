// What one look at Leads reads of D1 (src/domain/leads/lead-list.ts), which the open page does each minute: for each
// person on record, what scripts/lib/usage-budget.ts lets it, as the soak judges a release by. Every name is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  LEADS_ROWS_READ_FIXED,
  LEADS_ROWS_READ_PER_PERSON,
  TASKS_ROWS_READ_PER_NEW_LEAD,
} from "../../../scripts/lib/usage-budget.ts";
import { LEAD_QUEUES } from "../../../src/domain/leads/lead-tasks.ts";
import { aPerson, aVisit } from "../fixtures/index.ts";
import { appFor, fakeDependencies, request } from "../helpers.ts";
import { AGO, over, rowsReadBy } from "../jobs/cron-reads-fixtures.ts";
import { post } from "../ops/staff-fixtures.ts";
import { growthTeamOfTwo } from "./lead-fixtures.ts";

beforeEach(growthTeamOfTwo);

const ops = appFor("local", fakeDependencies(), {}, "ops");
const look = () => post(ops, "/api/leads/find", {});

/** What the leads numbered ?1 to ?2 have: two calls, a chat answered, a follow-up, and a patch near its end. */
const HISTORY = [
  `INSERT INTO leads (id, person_id, created_at, source, request_id) SELECT 'ld-' || i, 'l-' || i, '${AGO}', 'form', 'r' FROM n`,
  `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at)
   SELECT 'lco-' || i || '-' || v, 'l-' || i, 'whatsapp_visits', 'v' || v, 1, '${AGO}'
   FROM n CROSS JOIN (SELECT 1 AS v UNION ALL SELECT 2)`,
  `INSERT INTO lead_contacts (id, person_id, way, outcome, note, logged_by, at)
   SELECT 'lc-' || i || '-' || v, 'l-' || i, 'call', 'no_answer', NULL, 'neha@maneman.test', '${AGO}'
   FROM n CROSS JOIN (SELECT 1 AS v UNION ALL SELECT 2)`,
  `INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at)
   SELECT 'l-' || i, '${AGO}', 'contact', 'neha@maneman.test', '${AGO}' FROM n`,
  `INSERT INTO conversations (id, person_id, mobile_e164, opened_at, last_message_at, last_inbound_at, created_at, updated_at)
   SELECT 'lcv-' || i, 'l-' || i, '+9177' || printf('%08d', i), '${AGO}', '${AGO}', '${AGO}', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
   SELECT 'lcm-' || i || '-' || v, 'lcv-' || i, iif(v % 2 = 0, 'out', 'in'), iif(v % 2 = 0, 'neha@maneman.test', 'client'),
     'Hello', '${AGO}', '${AGO}'
   FROM n CROSS JOIN (SELECT 1 AS v UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4)`,
  `INSERT INTO current_patches (id, person_id, kind, fitted_month, ends_month, recorded_at)
   SELECT 'lp-' || i, 'l-' || i, 'silk', '2026-04', '2026-10', '${AGO}' FROM n`,
];

/** The leads of those numbers, each consulted, with all of it. */
async function leads(from: number, to: number): Promise<void> {
  for (let nth = from; nth <= to; nth += 1) {
    // As HISTORY writes it: D1 binds a number as a real.
    const id = `l-${String(nth)}.0`;
    // Each number its own digits twice over, so no two are one digit apart, as people's seldom are: the check for a
    // mistyped number reads those that are (src/domain/clients/number-checked.ts).
    const twice = String(nth).padStart(5, "0");
    await aPerson({ id, created_at: AGO, contactable: 1, mobile_e164: `+91${twice}${twice}` });
    await aVisit({ person_id: id, type: "consultation", status: "completed", window_start: AGO });
  }
  await env.DB.batch(HISTORY.map((sql) => over(sql, from, to)));
}

describe("a look at Leads", () => {
  it("reads no more than its budget for the people on record", async () => {
    await leads(1, 60);
    await rowsReadBy(look); // the console's settings, read once and kept
    const sixty = await rowsReadBy(look);
    expect((await (await look()).json<{ counts: { open: number } }>()).counts.open).toBe(60);
    await leads(61, 100);
    const hundred = await rowsReadBy(look);
    // A page of fifty is read in full either way, so what is left grows by the person alone.
    const perPerson = (hundred - sixty) / 40;
    expect(perPerson).toBeLessThanOrEqual(LEADS_ROWS_READ_PER_PERSON);
    expect(sixty - 60 * perPerson).toBeLessThanOrEqual(LEADS_ROWS_READ_FIXED);
  });

  it("reads a lead's own page in as many rows however many leads there are", async () => {
    const id = (await aPerson({ contactable: 1 })).id ?? "";
    const page = () => request(ops, `/api/leads/${id}`);
    const toNeha = () =>
      env.DB.prepare(
        `INSERT INTO lead_owners (person_id, email, since, assigned_by)
         SELECT id, 'neha@maneman.test', created_at, 'system' FROM people WHERE TRUE
         ON CONFLICT (person_id) DO UPDATE SET email = excluded.email`,
      ).run();
    await toNeha();
    await rowsReadBy(page); // the console's settings, read once and kept
    const alone = await rowsReadBy(page);
    await leads(1, 60);
    await toNeha();
    expect(await rowsReadBy(page)).toBe(alone);
  });
});

describe("the board's leads to call", () => {
  it("are found in no more than their budget for each lead of the week, called or not", async () => {
    const queue = LEAD_QUEUES.find(({ group }) => group === "lead_to_contact");
    const read = async () =>
      (
        await env.DB.prepare(queue?.sql ?? "")
          .bind("2026-01-01T00:00:00.000Z")
          .all()
      ).meta.rows_read;
    await leads(1, 20);
    const twenty = await read();
    await leads(21, 60);
    expect(((await read()) - twenty) / 40).toBeLessThanOrEqual(TASKS_ROWS_READ_PER_NEW_LEAD);
    expect(twenty).toBeLessThanOrEqual(20 * TASKS_ROWS_READ_PER_NEW_LEAD);
  });
});
