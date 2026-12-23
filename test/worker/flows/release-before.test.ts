// A version of a flow past what a release can run (migrations/0320_flow_engines.sql): the release goes on with the newest
// it can, those already on the later one included, and each keeps its place there for the release that can.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { ENGINE, ENGINE_BEFORE } from "../../../src/policy/flows.ts";
import { aPerson } from "../fixtures/index.ts";
import { markDatabase } from "../basics.ts";
import { remindOfCredits } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999999";
/** The last instant of 21 October 2026 in India. */
const ENDS = new Date("2026-10-21T18:29:59.999Z");
const evening = (date: string) => new Date(`${date}T12:30:00.000Z`);

/** A third version, the second's steps with `changed` IDs, as a release at `engine` publishes it. */
const publish = (engine: number, was = "last_after", is = was) =>
  env.DB.prepare(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT flow_id, 3, live_at, ?1, replace(definition, ?2, ?3) FROM flow_versions WHERE flow_id = 'credits' AND version = 2`,
  )
    .bind(engine, `"${was}"`, `"${is}"`)
    .run();
const theRun = () =>
  env.DB.prepare("SELECT version, step, step_left, on_version, on_step, outcome FROM flow_runs").first();

beforeEach(async () => {
  await markDatabase();
  await aPerson({ id: PERSON, mobile_e164: "+919810000092" });
  const given = { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: evening("2026-01-05") } as const;
  await grantCredits(env.DB, { ...given, expiresAt: ENDS }).run();
});

describe("a version the release before cannot run", () => {
  it("has its runs kept on the newest that one can, with no place, and its own beside it", async () => {
    await publish(ENGINE, "last_after", "till_last");
    expect(await remindOfCredits(evening("2026-09-21"))).toHaveLength(1);
    const kept = { version: 2, step: null, step_left: null, on_version: 3 };
    expect(await theRun()).toEqual({ ...kept, on_step: "till_last", outcome: null });
    expect(await remindOfCredits(evening("2026-10-14"))).toHaveLength(1);
    expect(await theRun()).toEqual({ ...kept, on_step: null, outcome: "done" });
  });

  it("changes nothing of how a run is kept where that one can run it", async () => {
    await publish(ENGINE_BEFORE);
    await remindOfCredits(evening("2026-09-21"));
    const own = { on_version: null, on_step: null, step_left: null };
    expect(await theRun()).toEqual({ ...own, version: 3, step: "last_after", outcome: null });
  });
});

describe("a version of a later release", () => {
  it("is passed over, and the one before it sends", async () => {
    await publish(ENGINE + 1);
    expect(await remindOfCredits(evening("2026-09-21"))).toHaveLength(1);
    expect(await theRun()).toMatchObject({ version: 2, on_version: null, step: "last_after" });
  });

  it("leaves its runs to go on by the one before, each message once, and keeps their place", async () => {
    await publish(ENGINE, "last_after", "till_last");
    expect(await remindOfCredits(evening("2026-09-21"))).toHaveLength(1);
    await env.DB.prepare("UPDATE flow_versions SET engine = ?1 WHERE version = 3")
      .bind(ENGINE + 1)
      .run();
    expect(await remindOfCredits(evening("2026-09-22"))).toEqual([]);
    expect(await theRun()).toMatchObject({ on_version: 3, on_step: "till_last", outcome: null });
    expect(await remindOfCredits(evening("2026-10-14"))).toHaveLength(1);
    expect(await remindOfCredits(evening("2026-10-15"))).toEqual([]);
  });
});
