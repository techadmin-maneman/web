// A technician's look at a job, which shows them a client's address and number, is written to the log beside its read,
// and its answer waits for the entry (docs/decisions/0350-the-consoles-speed.md): one whose entry cannot be written is
// refused, none of the job given.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { openTechnicianSession } from "../../../src/domain/dispatch/technicians.ts";
import { auditFailsFor } from "../audit-fails.ts";
import { captureLogs, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, JOB, working } from "../job-fixtures.ts";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

describe("a technician's look at a job", () => {
  it("is refused, none of the job given, when its entry cannot be written", async () => {
    const { tech } = await working();
    const session = await openTechnicianSession(env.DB, {
      technicianId: IMRAN,
      deviceId: "phone-look-123",
      label: "Chrome on Android",
      now: NOW,
    });
    const look = (db: D1Database) =>
      request(tech, `/api/tech/jobs/${JOB}`, { headers: { Cookie: `mm_tech=${session}` } }, { DB: db });

    const refused = await look(auditFailsFor(env.DB, "tech.call"));
    expect(refused.status).toBe(503);
    expect(await refused.text()).not.toContain("Rohit");

    const given = await look(env.DB);
    expect(given.status).toBe(200);
    expect(await given.text()).toContain("Rohit");
  });
});
