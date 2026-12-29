// A flow's call to somebody we have already spoken to goes without asking Growth
// (docs/decisions/0446-who-may-be-called.md). Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { mayRingSql } from "../../../src/domain/calls/who-may-be-called.ts";
import { markDatabase } from "../basics.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { lineToUs, over, SILENT } from "./line-to-us.ts";
import { MOBILE, PERSON, run } from "./someone-to-call.ts";

const SECOND = "+919810000064";
const NEW = "+919810000073";

let line = lineToUs();
beforeEach(async () => {
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await run(
    "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, '2026-10-01')",
    SECOND,
    PERSON,
  );
  line = lineToUs();
});

/** One call from a number, over and settled. */
async function called(from: string | null, more: Parameters<typeof over>[0] = {}) {
  line.calls.set("theirs", over({ from, ...more }));
  await line.rings("theirs", from);
  await line.settles(3);
}

describe("a flow's call to somebody", () => {
  const goesUnasked = (mobile: string) =>
    env.DB.prepare(`SELECT ${mayRingSql("p")} AS goes FROM people p WHERE p.mobile_e164 = ?1`)
      .bind(mobile)
      .first("goes");

  it.each([
    ["done", 1],
    ["asked_for_person", 1],
    ["call_later", 1],
    ["wrong_number", 0],
  ] as const)("asks Growth unless we have already spoken to them: %s", async (result, goes) => {
    expect(await goesUnasked(MOBILE)).toBe(0);
    await called(MOBILE, { result });
    expect(await goesUnasked(MOBILE)).toBe(goes);
  });

  it("asks Growth where they rang off and said nothing", async () => {
    await called(MOBILE, { transcript: SILENT, spoke: null });
    expect(await goesUnasked(MOBILE)).toBe(0);
  });

  it("goes to a lead that the call itself made", async () => {
    await called(NEW);
    expect(await goesUnasked(NEW)).toBe(1);
  });

  it("asks Growth of a number of theirs we have not spoken to them on", async () => {
    await called(SECOND);
    expect(await goesUnasked(MOBILE)).toBe(0);
  });

  it("asks Growth again once their number has changed", async () => {
    await called(MOBILE);
    expect(await goesUnasked(MOBILE)).toBe(1);
    await run("UPDATE people SET mobile_e164 = ?2 WHERE id = ?1", PERSON, NEW);
    expect(await goesUnasked(NEW)).toBe(0);
  });

  it("asks Growth where the number was given in a call, not the one it was on", async () => {
    await called(null, { told: { number: MOBILE } });
    expect(await goesUnasked(MOBILE)).toBe(0);
  });
});
