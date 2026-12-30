// Who rang us and whether Care took the call, as the provider's own record of it says (src/providers/calling/bolna-heard.ts).

import { expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { createBolnaCalling } from "../../../src/providers/calling/bolna.ts";
import { isStopHeard } from "../../../src/providers/calling/bolna-held.ts";
import { questionsOf, READ_AFTER_EVERY_CALL, READS_WITH } from "../../../src/providers/calling/bolna-questions.ts";

const readBack = (record: Readonly<Record<string, unknown>>) => {
  const provider = createBolnaCalling(
    { apiKey: "a-key", fromNumber: null },
    {
      log: createLogger(),
      fetch: () => Promise.resolve(Response.json({ id: "theirs", status: "completed", ...record })),
      agents: () => Promise.resolve([]),
    },
  );
  return provider.read("theirs", null);
};
const read = async (record: Readonly<Record<string, unknown>>) => {
  const call = await readBack(record);
  return call.state === "ended" ? call.heardFrom : call.state;
};
const from = (from_number: unknown, call_type = "inbound") => ({ telephony_data: { call_type, from_number } });
const MOBILE = "+919810000071";

/** What the list of an agent's calls comes to, and the address it was asked at. */
async function list(answer: () => Response) {
  const asked: string[] = [];
  const provider = createBolnaCalling(
    { apiKey: "a-key", fromNumber: null },
    {
      log: createLogger(),
      fetch: (input) => {
        asked.push(input instanceof Request ? input.url : String(input));
        return Promise.resolve(answer());
      },
      agents: () => Promise.resolve([]),
    },
  );
  const [start, end] = [new Date("2026-10-05T06:00:00Z"), new Date("2026-10-05T07:00:00Z")];
  return { heard: await provider.heard({ agent: "an agent", from: start, to: end, page: 2 }), asked };
}
const listed = (id: string, more: object) => ({ id, created_at: "2026-10-05T06:10:00Z", ...more });

it("lists the calls made to us, hidden ones too, and none we placed, whatever else cannot be read", async () => {
  const data = [
    listed("one", from(MOBILE)),
    listed("two", from("anonymous")),
    listed("ours", from(MOBILE, "outbound")),
    { id: "of no time", ...from(MOBILE) },
    listed("of a time not given", { created_at: null }),
    null,
    listed("not said", {}),
  ];
  const { heard, asked } = await list(() => Response.json({ data, has_more: true }));
  const at = new Date("2026-10-05T06:10:00Z");
  expect(heard).toEqual({
    calls: [
      { id: "one", mobileE164: MOBILE, at },
      { id: "two", mobileE164: null, at },
      { id: "not said", mobileE164: null, at },
    ],
    unread: 3,
    hasMore: true,
  });
  const { pathname, searchParams } = new URL(asked[0] ?? "");
  expect(pathname).toBe("/v2/agent/an%20agent/executions");
  expect(Object.fromEntries(searchParams)).toEqual({
    ...{ call_type: "inbound", from: "2026-10-05T06:00:00.000Z", to: "2026-10-05T07:00:00.000Z" },
    ...{ page_number: "2", page_size: "50" },
  });
});

it.each([
  ["refused", () => Response.json({}, { status: 429 })],
  ["of no shape we know", () => Response.json({ calls: [] })],
])("says nothing of the calls where the list is %s, rather than that there are none", async (_, answer) => {
  expect((await list(answer)).heard).toBeNull();
});

it.each([
  ["one from India", MOBILE, MOBILE],
  ["one from abroad", "+447700900123", "+447700900123"],
  ["hidden", "anonymous", null],
  ["empty", "", null],
  ["missing", null, null],
  ["masked by the provider", "+919*******71", null],
  ["of no shape we know", 42, null],
])("gives the number of a call to us: %s", async (_, given, mobileE164) => {
  expect(await read(from(given))).toEqual({ mobileE164, passed: null, at: null });
});

it.each([
  ["taken", { status: "completed", duration: "42" }, "taken"],
  ["not picked up", { status: "no-answer", duration: "0" }, "missed"],
  ["called completed, though nobody was on it", { status: "completed", duration: "0" }, "missed"],
  ["of no known length", { status: "busy" }, "missed"],
  ["not passed", null, null],
])("says whether Care took a call passed to them: %s", async (_, transfer_call_data, passed) => {
  expect(await read({ ...from(MOBILE), transfer_call_data })).toEqual({ mobileE164: MOBILE, passed, at: null });
});

it("takes no call we placed for one to us", async () => {
  expect(await read(from("+918000000000", "outbound"))).toBeNull();
});

it.each([
  ["does not say", {}],
  ["says it in a shape we do not know", { telephony_data: "inbound" }],
])("takes one asked after as made to us for one to us where its record %s", async (_, record) => {
  expect(await read(record)).toEqual({ mobileE164: null, passed: null, at: null });
});

it("says when a call to us began", async () => {
  const at = new Date("2026-10-05T06:10:00Z");
  expect(await read({ ...from(MOBILE), created_at: "2026-10-05T06:10:00Z" })).toMatchObject({ at });
  expect(await read({ ...from(MOBILE), created_at: "this morning" })).toMatchObject({ at: null });
});

const OURS = ["told_problem", "call_back_day", "call_back_time", "given_number"];
const questions = (kind: string) => questionsOf({ kind, finds: [], scorecard: [], never: [] });

it("has every call to us read for a problem, a time to call back and a number, and no call we place", () => {
  const askedOf = (kind: string) =>
    questions(kind)
      .map(({ name }) => name)
      .filter((name) => OURS.includes(name));
  expect(askedOf("calls_to_us")).toEqual(OURS);
  expect(askedOf("demo_booking")).toEqual([]);
});

it("takes a visit to book, move or cancel for a person asked for, on a call to us alone", () => {
  const means = (kind: string) =>
    questions(kind)
      .flatMap(({ objective_options: options }) => options ?? [])
      .find(({ value }) => value === "asked_for_person")?.condition;
  expect(means("calls_to_us")).toBe(
    "They asked to speak to a person, or to book, move or cancel a visit, or said yes to a call back from our team, whatever time they gave for it",
  );
  expect(means("demo_booking")).toBe(
    "They asked to speak to a person, or said yes to a call back from our team, whatever time they gave for it",
  );
});

it("hears a wish not to be called by the question its kind is asked", () => {
  const isHeard = (asked: string, kind: string) => {
    const dispositions = questions(asked).flatMap((each) => (each.name === "result" ? [{ ...each, id: "d" }] : []));
    const held = {
      categories: [{ id: "c", name: "result", model: READS_WITH, ...READ_AFTER_EVERY_CALL, dispositions }],
    };
    return isStopHeard(kind, held, []);
  };
  expect(isHeard("calls_to_us", "calls_to_us")).toBe(true);
  expect(isHeard("demo_booking", "demo_booking")).toBe(true);
  expect(isHeard("demo_booking", "calls_to_us")).toBe(false);
});

const given = (subjective: string | null) => ({ objective: null, subjective, status: "completed" });
const yes = { objective: "true", subjective: null, status: "completed" };

it("gives what they told us on it, and nothing they did not say", async () => {
  const answers = {
    told_problem: yes,
    call_back_day: given("2026-10-06"),
    call_back_time: given("16:30"),
    given_number: given("9810000072"),
  };
  expect(await readBack({ ...from(MOBILE), extracted_data: { answers } })).toMatchObject({
    toldUs: { problem: true, day: "2026-10-06", time: "16:30", number: "9810000072" },
  });
  const silent = { problem: false, day: null, time: null, number: null };
  expect(await readBack({ ...from(MOBILE), extracted_data: null })).toMatchObject({ toldUs: silent });
  expect(await readBack({ ...from(MOBILE, "outbound"), extracted_data: { answers } })).toMatchObject({ toldUs: null });
});
