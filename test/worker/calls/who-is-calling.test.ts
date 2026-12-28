// The calling provider's question as a call to us comes in (src/routes/hooks/callers.ts): what its agent is told, in time
// whatever fails, and that nobody else learns anything. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { settleCalls } from "../../../src/domain/calls/settling-calls.ts";
import { whoIsCalling } from "../../../src/domain/calls/who-is-calling.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { CALL_NUMBER } from "@maneman/web-kit/whatsapp";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { lineToUs, over } from "./line-to-us.ts";
import { approve } from "./made-up-agents.ts";
import { MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";
import { LINES } from "./two-providers.ts";

const TOKEN = "a-calling-token-of-thirty-two-characters";
const SECOND = "+919810000064";
const NEW = "+919810000073";
const OURS = "+919810000099";
const CARE = "+919810000081";
const ITS_ADDRESS = "13.126.9.249";
const SETTINGS = { apiKey: "k", fromNumber: OURS, webhookToken: TOKEN, allowlist: [] };
const [[, make]] = LINES;

let logs: ReturnType<typeof captureLogs>;
beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await run(
    "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, ?2, '2026-10-01')",
    SECOND,
    PERSON,
  );
  await approve("calls_to_us", { told: ["first_name", "lead_or_client"] });
  await run(
    `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version)
     SELECT 'calls_to_us', 'bolna', 'our-agent', 'live', MAX(version) FROM call_kind_versions
     WHERE kind_id = 'calls_to_us' AND approved_at IS NOT NULL`,
  );
});

interface Asks {
  readonly from?: string;
  readonly token?: string;
  readonly address?: string;
  readonly agent?: string;
  readonly at?: string;
  readonly isOn?: boolean;
  readonly db?: D1Database;
}
const alerts: string[] = [];
const closed: string[] = [];
async function asks({ from, token = TOKEN, address = ITS_ADDRESS, agent = "our-agent", at, isOn = true, db }: Asks) {
  const deps = fakeDependencies({
    now: () => (at === undefined ? NOW : new Date(at)),
    calling: make().provider,
    alertOnce: ({ key }) => {
      alerts.push(key);
      return Promise.resolve();
    },
    resolveAlert: (...keys) => {
      closed.push(...keys);
      return Promise.resolve();
    },
  });
  const query = new URLSearchParams({
    ...{ agent_id: agent, execution_id: "theirs" },
    ...(from === undefined ? {} : { contact_number: from }),
  });
  const headers = { Authorization: `Bearer ${token}`, "CF-Connecting-IP": address };
  const app = appFor("local", deps, { calling: isOn ? SETTINGS : { ...SETTINGS, webhookToken: null } });
  const path = `/api/hooks/calls/caller?${query.toString()}`;
  const response = await request(app, path, { headers }, db === undefined ? {} : { DB: db });
  return { status: response.status, said: await response.json<Record<string, string>>() };
}
/** So many seconds before the question is asked. */
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000).toISOString();
const written = async () =>
  (await env.DB.prepare("SELECT provider_call_id, mobile_e164, kind_version FROM calls_to_us").all()).results;

const ASKED_FOR_NAME = /May I know your name\?/;
/** Every name the agent's words use, where nothing is known of whoever calls. */
const NOTHING_KNOWN = {
  ...{ first_name: "(name not known)", space_name: "", comma_name: "", care: "away" },
  about: expect.stringMatching(/^We could not look up who is calling/) as string,
};

it.each([MOBILE, SECOND])("tells the agent what its kind may tell, and writes the call down: %s", async (from) => {
  const { status, said } = await asks({ from });
  expect(status).toBe(200);
  expect(said).toMatchObject({ first_name: "Karan", space_name: " Karan", comma_name: ", Karan", care: "away" });
  expect(said.about).toMatch(/^We know who is calling: greet them, and go straight to what they called about\.\n/);
  expect(said.about).toContain('First name: "Karan"');
  expect(said.about).not.toMatch(ASKED_FOR_NAME);
  expect(await written()).toEqual([{ provider_call_id: "theirs", mobile_e164: from, kind_version: 2 }]);
});

it("keeps a name from an agent whose kind is not told it", async () => {
  await approve("calls_to_us", { told: [] });
  await run(
    "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us')",
  );
  const { said } = await asks({ from: MOBILE });
  expect(said.space_name).toBe("");
  expect(said.about).toContain("We know who is calling");
  expect(JSON.stringify(said)).not.toContain("Karan");
});

it.each([
  ["new to us", NEW, /are new to us/, NEW],
  ["from abroad", "+447700900123", /are new to us/, "+447700900123"],
  ["hidden", "anonymous", /number is hidden.*ask for a number to reach them on/, null],
  ["missing", undefined, /number is hidden/, null],
  ["one of our own, as a forward shows it", OURS, /number is hidden/, null],
  ["the line the site gives to call", `+${CALL_NUMBER}`, /number is hidden/, null],
])("tells the agent what to ask a caller: %s", async (_, from, about, kept) => {
  const { said } = await asks({ from });
  expect(said).toMatchObject({ first_name: "(name not known)", space_name: "", comma_name: "" });
  expect(said.about).toMatch(about);
  expect(said.about).toMatch(ASKED_FOR_NAME);
  expect(await written()).toMatchObject([{ mobile_e164: kept }]);
});

it("tells nothing of somebody erased, and of one merged tells the record that stands", async () => {
  const other = "55555555-5555-4555-8555-5555555555c9";
  await insertPerson(other, NEW, "Vikram Anand");
  await run("UPDATE people SET merged_into = ?1 WHERE id = ?2", PERSON, other);
  expect((await asks({ from: NEW })).said.first_name).toBe("Karan");
  await run("UPDATE people SET erased_at = '2026-10-04' WHERE id = ?1", PERSON);
  const { said } = await asks({ from: MOBILE });
  expect(said.space_name).toBe("");
  expect(said.about).toMatch(/new to us/);
});

it.each([
  ["in Care's hours, with a number for them", CARE, CARE, "2026-10-05T06:00:00Z", "there"],
  ["out of their hours", CARE, CARE, "2026-10-05T17:00:00Z", "away"],
  ["with no number for them, at any hour", null, null, "2026-10-05T06:00:00Z", "away"],
  ["while its agent has the number before", CARE, SECOND, "2026-10-05T06:00:00Z", "away"],
  ["while nobody knows which number its agent has", CARE, null, "2026-10-05T06:00:00Z", "away"],
  ["once the number is emptied, though its agent has it still", null, CARE, "2026-10-05T06:00:00Z", "away"],
])("says whether Care can take a call: %s", async (_, number, sent, at, care) => {
  if (number !== null)
    await run(
      "INSERT INTO call_rules (key, value, set_by, set_at) VALUES ('care_number', ?1, 'neha', '2026-10-01')",
      number,
    );
  if (sent !== null) await run("UPDATE call_agents SET rules_sent = json_object('care_number', ?1)", sent);
  expect((await asks({ from: NEW, at })).said.care).toBe(care);
});

it("writes a call down once, however often it is asked about", async () => {
  await asks({ from: MOBILE });
  await asks({ from: MOBILE });
  expect(await written()).toHaveLength(1);
  // Read first once most are over, two minutes from now.
  expect(await env.DB.prepare("SELECT ask_at FROM calls_to_us").first("ask_at")).toBe(ago(-120));
});

it("reads a number whose plus came as a space, as one left as it is in an address does", async () => {
  expect((await asks({ from: MOBILE.replace("+", " ") })).said.first_name).toBe("Karan");
  expect(await written()).toMatchObject([{ mobile_e164: MOBILE }]);
});

it("knows its agent however the ID is written", async () => {
  await run("UPDATE call_agents SET agent_id = '0a1b2c3d-0000-4000-8000-00000000000f'");
  expect((await asks({ from: MOBILE, agent: "0A1B2C3D00004000800000000000000F" })).said.first_name).toBe("Karan");
});

it("asks the name of somebody kept without one", async () => {
  await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
  const { said } = await asks({ from: MOBILE });
  expect(said).toMatchObject({ first_name: "(name not known)", space_name: "" });
  expect(said.about).toMatch(ASKED_FOR_NAME);
  expect(said.about).not.toMatch(/new to us/);
});

it("leaves to Care, by no name, a call of somebody erased between the ring and the question", async () => {
  await run("UPDATE people SET erased_at = ?1, mobile_e164 = 'gone' WHERE id = ?2", ago(20), PERSON);
  await run("DELETE FROM second_numbers");
  await asks({ from: MOBILE });
  const line = lineToUs();
  line.calls.set("theirs", over({ from: MOBILE, at: new Date(ago(25)) }));
  const later = new Date(NOW.getTime() + 5 * 60_000);
  await settleCalls({
    ...{ db: env.DB, provider: line.provider, now: later, budget: createCallBudget(40), log: createLogger() },
    ...{ requestId: "to-us", opens: 570, isOurs: () => false, isTest: () => false },
  });
  const rows = await env.DB.prepare("SELECT maybe_erased, mobile_e164 FROM calls_to_us").all();
  expect(rows.results).toEqual([{ maybe_erased: 1, mobile_e164: null }]);
  const people = await env.DB.prepare("SELECT COUNT(*) AS n FROM people WHERE erased_at IS NULL").first("n");
  expect(people).toBe(0);
});

it("closes the alert for refused questions as one is taken again", async () => {
  closed.splice(0);
  await asks({ from: MOBILE, token: "another-token-of-thirty-two-characters" });
  expect(closed).toEqual([]);
  await asks({ from: MOBILE });
  expect(closed).toContain("webhook_refused:calls");
});

describe("anybody else", () => {
  beforeEach(() => alerts.splice(0));

  it.each([
    ["with a wrong token", { token: "another-token-of-thirty-two-characters" }, "webhook_refused:calls"],
    ["with our token, from another address", { address: "203.0.113.9" }, "call_lookup_address"],
  ])("is refused %s, the same whoever is asked of, and is told of", async (_, by, key) => {
    const [known, unknown] = [await asks({ ...by, from: MOBILE }), await asks({ ...by, from: NEW })];
    const plain = ({ status, said }: typeof known) =>
      JSON.stringify([status, said]).replace(/"request_id":"[^"]*"/, "");
    expect(known.status).toBe(401);
    expect(plain(known)).toBe(plain(unknown));
    expect(alerts).toContain(key);
    expect(await written()).toEqual([]);
  });

  it("is not there until a token is set, and is told nothing by a question that names no agent", async () => {
    expect((await asks({ from: MOBILE, isOn: false })).status).toBe(404);
    expect((await asks({ from: MOBILE, agent: "" })).said).toEqual(NOTHING_KNOWN);
    expect(JSON.stringify(logs.lines())).toContain("callers_hook_unreadable");
    expect(await written()).toEqual([]);
  });

  it("learns nothing of anybody by another agent, and none of it is kept", async () => {
    const { said } = await asks({ from: MOBILE, agent: "somebody-elses" });
    expect(said.about).toMatch(/^We could not look up who is calling/);
    expect(JSON.stringify(said)).not.toContain("Karan");
    expect(await written()).toEqual([]);
  });

  it.each([
    ["another kind", "UPDATE call_agents SET kind_id = 'demo_booking'"],
    ["another provider", "UPDATE call_agents SET provider = 'sparrow'"],
  ])("learns nothing of anybody by an agent of %s", async (_, sql) => {
    await run(sql);
    expect((await asks({ from: MOBILE })).said).toEqual(NOTHING_KNOWN);
    expect(await written()).toEqual([]);
  });

  it("is answered only so often in an hour", async () => {
    await run(
      "INSERT INTO counters (scope, key, window_start, count) VALUES ('call_lookup', 'all', '2026-10-05T11', 300)",
    );
    expect((await asks({ from: MOBILE })).said).toEqual(NOTHING_KNOWN);
    expect(await written()).toEqual([]);
    expect((await asks({ from: MOBILE, at: "2026-10-05T08:00:00Z" })).said.first_name).toBe("Karan");
  });
});

it("logs the address refused, for ops to hold against the provider's own", async () => {
  await asks({ from: MOBILE, address: "203.0.113.9" });
  expect(logs.lines()).toContainEqual(
    expect.objectContaining({ event: "callers_hook_other_address", asked_from: "203.0.113.9" }),
  );
});

it("leaves nothing of a person in the log, whatever it is asked", async () => {
  await asks({ from: MOBILE });
  await asks({ from: MOBILE, address: "203.0.113.9" });
  await asks({ from: MOBILE, agent: "somebody-elses" });
  expect(JSON.stringify(logs.lines())).not.toMatch(/9810000062|Karan|a-calling-token/);
});

describe("where the database is slow", () => {
  /** The database, each read that has `named` in it held until it is let go, or failing. */
  function heldAt(named: string, isFailing = false) {
    const { promise: gate, resolve: letGo } = Promise.withResolvers<undefined>();
    const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(statement, {
        get: (own, key) => {
          if (key === "bind") return (...values: unknown[]) => wrap(own.bind(...values));
          if (key !== "first" && key !== "all") return Reflect.get(own, key) as unknown;
          return async (...given: [string]) => {
            if (isFailing) throw new Error("lost");
            await gate;
            return own[key](...given);
          };
        },
      });
    const db = {
      prepare: (sql: string) => (sql.includes(named) ? wrap(env.DB.prepare(sql)) : env.DB.prepare(sql)),
      batch: env.DB.batch.bind(env.DB),
    } as D1Database;
    return { db, letGo };
  }
  const calling = (db: D1Database, late: Promise<void>) =>
    whoIsCalling(
      {
        ...{ db, now: NOW, log: createLogger(), provider: "bolna" },
        isSame: (one, other) => one === other,
        isOurs: () => Promise.resolve(() => false),
        isCareThere: () => Promise.resolve(true),
      },
      { id: "theirs", agent: "our-agent", mobileE164: MOBILE },
      late,
    );
  const { promise: never } = Promise.withResolvers<undefined>();

  it("is answered in time with nothing told of anybody, and keeps the call all the same", async () => {
    const { db, letGo } = heldAt("FROM people p");
    const { told, done } = calling(db, Promise.resolve());
    const { firstName, about } = await told;
    expect(firstName).toBeNull();
    expect(about).toMatch(/could not look up who is calling/);
    expect(about).not.toMatch(ASKED_FOR_NAME);
    letGo(undefined);
    await done;
    expect(await written()).toMatchObject([{ mobile_e164: MOBILE }]);
  });

  it("gives the name where that was in time and the rest was not", async () => {
    const { db, letGo } = heldAt("lead");
    const { promise: late, resolve: isLate } = Promise.withResolvers<undefined>();
    const { told, done } = calling(db, late);
    // The call's own row is written beside the name, so once it is there the name is asked for.
    for (let looks = 0; looks < 200 && (await written()).length === 0; looks += 1);
    for (let turns = 0; turns < 20; turns += 1) await env.DB.prepare("SELECT 1").first();
    isLate(undefined);
    expect(await told).toMatchObject({ firstName: "Karan" });
    letGo(undefined);
    await done;
  });

  it.each([
    ["the caller", "FROM people p"],
    ["how often it was asked", "counters"],
  ])("is answered by the route before the provider stops waiting, while %s is read", async (_, named) => {
    const { db, letGo } = heldAt(named);
    const app = appFor("local", fakeDependencies({ now: () => NOW, calling: make().provider }), { calling: SETTINGS });
    const after: Promise<unknown>[] = [];
    const context = {
      waitUntil: (work: Promise<unknown>) => void after.push(work),
      passThroughOnException: () => undefined,
      props: {},
    };
    const query = new URLSearchParams({ agent_id: "our-agent", execution_id: "theirs", contact_number: MOBILE });
    const headers = { Authorization: `Bearer ${TOKEN}`, "CF-Connecting-IP": ITS_ADDRESS };
    const url = `https://maneman.test/api/hooks/calls/caller?${query.toString()}`;
    const response = await app.request(url, { headers }, { ...env, DB: db }, context);
    expect([response.status, await response.json()]).toEqual([200, NOTHING_KNOWN]);
    letGo(undefined);
    await Promise.all(after);
    expect(await written()).toMatchObject([{ mobile_e164: MOBILE }]);
  });

  it.each(["counters", "call_rules", "call_agents", "FROM people p"])(
    "is answered with every name its words use where what is read of %s fails",
    async (named) => {
      const { status, said } = await asks({ from: MOBILE, db: heldAt(named, true).db });
      expect(status).toBe(200);
      expect(Object.keys(said).sort()).toEqual(Object.keys(NOTHING_KNOWN).sort());
      expect(Object.values(said).every((each) => typeof each === "string")).toBe(true);
    },
  );

  it("is told as ever where how often it was asked cannot be counted", async () => {
    const { said } = await asks({ from: MOBILE, db: heldAt("counters", true).db });
    expect(said.first_name).toBe("Karan");
  });

  it("answers and says why in the log where a read fails", async () => {
    const { db } = heldAt("FROM people p", true);
    const { told, done } = calling(db, never);
    expect(await told).toMatchObject({ firstName: null, isCareThere: true });
    await done;
    expect(JSON.stringify(logs.lines())).toContain("caller_not_looked_up");
    expect(await written()).toHaveLength(1);
  });
});
