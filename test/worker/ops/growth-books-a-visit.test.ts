// A visit booked by a member of Growth, with the Staff list enforced and the Idempotency-Key the console sends: whether
// the client named in the body is a lead is asked before the write is kept under its key, and both read the body
// (src/http/lead-asked.ts, src/http/idempotency.ts). Every name, number and address is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { aGenericFirstFit } from "../fixtures/index.ts";
import { captureLogs, markDatabase, request } from "../helpers.ts";
import { bindings, holdsCount, IMRAN, ROHIT, rohit, technician, WEDNESDAY } from "./ops-visits-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "./staff-fixtures.ts";

const GROWTH = "growth@maneman.test";
/** Growth, with Dispatch in one city: let in by either, so whether the client is a lead is asked of them too. */
const GROWTH_IN_GURGAON = "growth.gurgaon@maneman.test";
/** Growth in one city alone, not the client's. */
const GROWTH_IN_MUMBAI = "growth.mumbai@maneman.test";
const DEMO = { client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" };
const KEY = "press-0001";

const send = (email: string, body: string) =>
  request(
    opsAs(person(email)),
    "/api/visits",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test", "Idempotency-Key": KEY },
      body,
    },
    bindings(),
  );

const codeOf = async (answer: Response) => (await answer.json<{ error: { code: string } }>()).error.code;

const booked = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM slot_holds WHERE state = 'booked'").first<{ n: number }>())?.n;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await listStaff(GROWTH, ["growth:act:national"]);
  await listStaff(GROWTH_IN_GURGAON, ["growth:act:national", "dispatch:act:city:Gurgaon"]);
  await listStaff(GROWTH_IN_MUMBAI, ["growth:act:city:Mumbai"]);
  await enforce();
});

describe("a visit booked by Growth under a key", () => {
  it("books a lead's free demo once, answering the same press again as it did", async () => {
    await rohit();
    const first = await send(GROWTH, JSON.stringify(DEMO));
    expect(first.status).toBe(201);
    const answer = await first.json();
    expect(answer).toMatchObject({ outcome: "booked", date: WEDNESDAY });

    const again = await send(GROWTH, JSON.stringify(DEMO));
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual(answer);
    expect(await booked()).toBe(1);
  });

  it("refuses the key with another body", async () => {
    await rohit();
    expect((await send(GROWTH, JSON.stringify(DEMO))).status).toBe(201);
    const other = await send(GROWTH, JSON.stringify({ ...DEMO, window: "afternoon" }));
    expect(other.status).toBe(422);
    expect(await codeOf(other)).toBe("idempotency_key_reused");
    expect(await booked()).toBe(1);
  });

  it("is not permitted for a client already fitted", async () => {
    await rohit("fitted");
    const answer = await send(GROWTH, JSON.stringify(DEMO));
    expect(answer.status).toBe(403);
    expect(await codeOf(answer)).toBe("not_permitted");
    expect([await booked(), await holdsCount()]).toEqual([0, 0]);
  });

  it("does not find a lead of another city than their own", async () => {
    await rohit();
    const answer = await send(GROWTH_IN_MUMBAI, JSON.stringify(DEMO));
    expect(answer.status).toBe(404);
    expect([await booked(), await holdsCount()]).toEqual([0, 0]);
  });

  it("is refused as a bad request where the date is not one, its key free for the right one", async () => {
    await rohit();
    const answer = await send(GROWTH, JSON.stringify({ ...DEMO, date: "Wednesday" }));
    expect(answer.status).toBe(400);
    expect(await codeOf(answer)).toBe("invalid_request");
    expect((await send(GROWTH, JSON.stringify(DEMO))).status).toBe(201);
  });

  it.each(['{"client":', "", "{}"])("is refused as a bad request where the body is %j", async (body) => {
    const answer = await send(GROWTH_IN_GURGAON, body);
    expect(answer.status).toBe(400);
    expect(await codeOf(answer)).toBe("invalid_request");
  });

  it.each(['{"client":', "", "{}"])(
    "is not permitted to Growth alone where the body is %j, naming no lead",
    async (body) => {
      const answer = await send(GROWTH, body);
      expect(answer.status).toBe(403);
      expect(await codeOf(answer)).toBe("not_permitted");
    },
  );

  it("books a client in their own city who is already fitted, for one with Dispatch there", async () => {
    await rohit("fitted");
    const answer = await send(GROWTH_IN_GURGAON, JSON.stringify({ ...DEMO, kind: "service" }));
    expect(answer.status).toBe(201);
  });
});
