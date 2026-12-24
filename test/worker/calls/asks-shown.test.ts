// Where a call to a number nobody has proved is told of: the person's Timeline, and the flow it waits in
// (docs/decisions/0446-who-may-be-called.md).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { flowInFull } from "../../../src/domain/flows/flows.ts";
import { askLines } from "../../../src/domain/timeline/ask-lines.ts";
import { createLogger } from "../../../src/log.ts";
import { NOW, PERSON, run, someoneAskedAbout } from "./someone-to-call.ts";

beforeEach(someoneAskedAbout);

const ends = (outcome: string, by: string | null = null) =>
  env.DB.prepare("UPDATE call_asks SET outcome = ?1, decided_by = ?2, ended_at = asked_at").bind(outcome, by).run();
const line = { id: "a-1", at: NOW.toISOString(), kind: "call_ask", nth: 1 };

it.each([
  ["call", "neha@example.com", { side: "staff", name: "neha@example.com" }],
  ["dont_call", "neha@example.com", { side: "staff", name: "neha@example.com" }],
  ["passed", null, { side: "nobody", name: null }],
])("tells on the Timeline of one that ended with %s, and by whom", async (outcome, decidedBy, by) => {
  await ends(outcome, decidedBy);
  expect(await askLines(env.DB, PERSON)).toEqual([{ ...line, outcome, by, flow: expect.any(String) as string }]);
});

it("tells of a proof by the client, once the call has gone", async () => {
  await ends("proved");
  expect(await askLines(env.DB, PERSON)).toEqual([]);
  await run("UPDATE calls SET state = 'placed', tries = 1, placed_at = ?1", NOW.toISOString());
  expect(await askLines(env.DB, PERSON)).toMatchObject([{ outcome: "proved", by: { side: "client" } }]);
});

it("tells of none that still waits, or was wanted no longer", async () => {
  expect(await askLines(env.DB, PERSON)).toEqual([]);
  await ends("let_go");
  expect(await askLines(env.DB, PERSON)).toEqual([]);
});

it("counts who waits for a yes at the call, until there is one", async () => {
  const counts = async () => {
    const flow = await flowInFull(env.DB, "credits", { now: NOW, log: createLogger() });
    return [flow?.waiting, flow?.awaiting_yes];
  };
  expect(await counts()).toEqual([{ first: 1 }, { first: 1 }]);
  await ends("call", "neha@example.com");
  expect(await counts()).toEqual([{ first: 1 }, {}]);
});
