// A kind of call that books a demo and moves a visit too (src/policy/call-kinds.ts): which of the two a caller is offered times
// for. NOW is Monday 5 October 2026. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { visitWords } from "../../../src/policy/visit-words.ts";
import { ANSWERS } from "../../../src/routes/hooks/call-bookings.ts";
import { IMRAN, visit } from "../booking/client-booking-fixtures.ts";
import { savedAddress } from "../helpers.ts";
import { type Answer, asksWith, calls, FRIDAY, NEW, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { approve } from "./made-up-agents.ts";
import { heldAt, heldFor } from "./slow-database.ts";
import { PERSON, run } from "./someone-to-call.ts";

const FRIDAY_AT = "2026-10-09T06:00:00.000Z";
const ON_FRIDAY = { day: FRIDAY, time: "11:30", said: "Fri 9 Oct, 11:30 am" };

beforeEach(async () => {
  await setUp();
  await approve("calls_to_us", { books: "both" });
  await run(
    "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us')",
  );
  await savedAddress(PERSON, SERVED);
});

const asks = async (what: "times" | "demo" | "move", body: object): Promise<Answer> =>
  (await asksWith(what, JSON.stringify(body))).body;

it("offers the times to move the visit they have, which is named", async () => {
  await visit(PERSON, "service", "scheduled", FRIDAY_AT, IMRAN);
  const answer = await asks("times", { reference: await rings() });
  expect(answer).toMatchObject({ answer: "times", visit: ON_FRIDAY });
});

it.each([
  ["a client with no visit to come", undefined],
  ["somebody new", NEW],
])("offers the times for a demo to %s, and names no visit", async (_who, from) => {
  const answer = await asks("times", { reference: await rings(from), pincode: SERVED });
  expect(answer.answer).toBe("times");
  expect(answer).not.toHaveProperty("visit");
});

it("books a demo on the call, then moves it on the same call", async () => {
  const reference = await rings(NEW);
  const demo = { reference, day: FRIDAY, time: "11:30", pincode: SERVED, name: "Vikram", messages: true };
  expect(await asks("demo", demo)).toMatchObject({ answer: "booked", visit: ON_FRIDAY });
  expect(await asks("move", { reference, day: "2026-10-10", time: "15:00" })).toMatchObject({ answer: "moved" });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM appointments").first("n")).toBe(1);
});

it("books no demo beside a visit to come, and moves none that is not there", async () => {
  const none = await asks("move", { reference: await rings(), day: FRIDAY, time: "11:30" });
  expect(none).toEqual({ answer: "no_visit" });
  await visit(PERSON, "service", "scheduled", FRIDAY_AT, IMRAN);
  const demo = await asks("demo", { reference: await rings(), day: "2026-10-10", time: "15:00" });
  expect(demo).toEqual({ answer: "has_visit", visit: ON_FRIDAY });
});

it("has every answer of the routes in the words of an agent that books and moves", () => {
  const words = visitWords("both", "offer a call back.");
  expect(ANSWERS.filter((answer) => !words.includes(`"${answer}"`))).toEqual([]);
});

it("answers one call 20 times in an hour and no more, which takes nothing from the others", async () => {
  const reference = await rings();
  expect((await asks("times", { reference })).answer).not.toBe("call_care");
  await run(
    "UPDATE counters SET count = 19 WHERE scope = 'call_booking:call' AND key = ?1",
    reference.split(".")[0] ?? "",
  );
  expect((await asks("times", { reference })).answer).not.toBe("call_care");
  const counted = () => env.DB.prepare("SELECT count FROM counters WHERE scope = 'call_booking'").first("count");
  const before = await counted();
  expect(await asks("times", { reference })).toEqual({ answer: "call_care" });
  expect(await counted()).toBe(before);
  expect((await asks("times", { reference: await calls() })).answer).toBe("times");
});

it.each(["demo", "move"] as const)(
  "speaks of no message for a %s with no time it could read, where it cannot tell yet",
  async (what) => {
    if (what === "move") await visit(PERSON, "service", "scheduled", FRIDAY_AT, IMRAN);
    const slow = heldAt("FROM serviceable_pincodes p");
    const body = JSON.stringify({ reference: await rings(), day: FRIDAY, time: "3:00 pm" });
    const { body: answer } = await heldFor(slow, () => asksWith(what, body, { db: slow.db }));
    expect(answer).toEqual({ answer: "not_yet", messages: "no" });
  },
);
