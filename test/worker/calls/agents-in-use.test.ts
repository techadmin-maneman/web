// Which agent a call goes by (src/domain/calls/call-agents.ts): it waits while its kind has none, and is kept with the
// version it went on. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { agentsInUse } from "../../../src/domain/calls/call-agents.ts";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import type { Pass } from "../../../src/domain/flows/pass.ts";
import { callStep } from "../../../src/domain/flows/step-kinds.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createBolnaCalling } from "../../../src/providers/calling/bolna.ts";
import {
  namesOf,
  questionsOf,
  READ_AFTER_EVERY_CALL,
  READS_WITH,
} from "../../../src/providers/calling/bolna-questions.ts";
import type { CallingProvider } from "../../../src/providers/calling/index.ts";
import { captureLogs } from "../basics.ts";
import { approve } from "./made-up-agents.ts";
import { after, limits, PERSON, run, someoneToCall, SOURCE, theCall, theStep } from "./someone-to-call.ts";
import { LINES, nested } from "./two-providers.ts";

const KIND = "service_due";
const [[, ours]] = LINES;
/** What our agents are asked of a wish not to be called, as the provider gives it back. */
const [STOP] = questionsOf({ finds: [], scorecard: [], never: [] });
const HEARS = {
  id: "category-1",
  name: "result",
  model: READS_WITH,
  ...READ_AFTER_EVERY_CALL,
  dispositions: [{ ...STOP, id: "disposition-1" }],
};

const passAt = (now: Date): Pass => ({
  db: env.DB,
  now,
  log: createLogger(),
  hours: 18,
  valueOf: () => null,
  kinds: { call: callStep },
});
const agent = (kind: string, live: string | null) =>
  run(
    `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version) VALUES (?1, 'bolna', ?1 || '-agent', NULLIF(?2, ''), 4)`,
    kind,
    live ?? "",
  );
const minute = (at: number, provider: CallingProvider) =>
  serveCalls(env.DB, () => Promise.resolve(passAt(after(at))), [SOURCE], {
    provider,
    settings: null,
    requestId: "calls",
    limits,
    budget: createCallBudget(40),
  });

/** The flows do not read a step that names its kind yet, so it is named once its call is made. */
const namesItsKind = () =>
  run(
    `UPDATE flow_versions SET definition = (SELECT json_set(definition, '$.steps[' || s.key || '].call_kind', ?1)
       FROM json_each(definition, '$.steps') s WHERE s.value ->> '$.kind' = 'call' LIMIT 1) WHERE version = 3`,
    KIND,
  );

beforeEach(someoneToCall);

it("has a call wait until its kind has an agent, then keeps the version it went on", async () => {
  const line = ours();
  const ready: string[] = [];
  const provider: CallingProvider = {
    ...line.provider,
    hearsStop: () => Promise.resolve({ state: "yes" }),
    kindsReady: () => Promise.resolve(ready),
    place: async (call) => ({ ...(await line.provider.place({ ...call, kind: null })), kindVersion: 4 }) as never,
  };
  await minute(0, provider);
  await minute(1, provider);
  expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
  expect(line.asked).toEqual([]);

  await namesItsKind();
  ready.push("demo_booking");
  await minute(2, provider);
  expect(line.asked).toEqual([]);
  ready.push(KIND);
  await minute(3, provider);
  expect(await theCall()).toMatchObject({ state: "placed", tries: 1 });
  expect(await env.DB.prepare("SELECT kind_id, kind_version FROM calls").first()).toEqual({
    kind_id: KIND,
    kind_version: 4,
  });
});

it("has as ready only an agent brought live, of a kind not retired, at the provider asked", async () => {
  await agent(KIND, "version-1");
  await agent("demo_booking", null);
  await agent("visit_reminder", "version-2");
  await run(
    "UPDATE call_kinds SET retired_at = ?1, retired_by = 'x' WHERE id = 'visit_reminder'",
    after(0).toISOString(),
  );
  expect(await agentsInUse(env.DB, "bolna")).toEqual([
    { kind: KIND, id: `${KIND}-agent`, version: "version-1", kindVersion: 4 },
  ]);
  expect(await agentsInUse(env.DB, "sparrow")).toEqual([]);
});

describe("a call of a kind whose agent is live", () => {
  let isThere: boolean;
  let answer: () => Response;
  let placed: { readonly user_data: { readonly reference: string } }[];
  let read: Readonly<Record<string, unknown>>;
  /** What its agent is asked to hear of a call. */
  let heard: () => Response;
  const provider = () =>
    createBolnaCalling(
      { apiKey: "a-key", fromNumber: null },
      {
        log: createLogger(),
        agents: () => agentsInUse(env.DB, "bolna"),
        fetch: async (input, init) => {
          const request = new Request(input, init);
          const { pathname } = new URL(request.url);
          if (pathname.endsWith("/extraction-categories")) return heard();
          if (pathname !== "/call") return Response.json(read);
          // "A version that doesn't exist, belongs to another agent or was deleted returns 404":
          // https://www.bolna.ai/docs/api-reference/calls/make.md
          if (!isThere) return Response.json({ message: "Agent version not found." }, { status: 404 });
          placed.push(await request.json());
          return answer();
        },
      },
    );
  const inUse = () => env.DB.prepare("SELECT agent_id, live_version FROM call_agents").first();
  const kept = () => env.DB.prepare("SELECT kind_id, kind_version, answers FROM calls").first();

  beforeEach(async () => {
    isThere = true;
    heard = () => Response.json({ categories: [HEARS] });
    placed = [];
    read = { id: "exec-1", status: "ringing" };
    answer = () => Response.json({ execution_id: "exec-1" });
    // Its call is made while its kind has no agent, so that none is placed before the step names it.
    await minute(0, provider());
    await namesItsKind();
    await approve(KIND, { finds: [{ key: "bald", name: "Whether they wear a patch", type: "yes_no" }] });
    await agent(KIND, "version-1");
    await run(
      "UPDATE call_agents SET kind_version = (SELECT max(version) FROM call_kind_versions WHERE kind_id = ?1)",
      KIND,
    );
  });

  it("waits, its tries unspent, where the provider no longer has it, and goes once it is made again", async () => {
    isThere = false;
    for (const at of [1, 2, 61, 121, 301]) await minute(at, provider());
    expect([await theCall(), await theStep()]).toMatchObject([{ state: "due", tries: 0 }, { state: "waiting" }]);
    expect(await inUse()).toEqual({ agent_id: `${KIND}-agent`, live_version: null });
    isThere = true;
    await run("UPDATE call_agents SET agent_id = 'made-again', live_version = 'version-9'");
    await minute(302, provider());
    expect(await theCall()).toMatchObject({ state: "placed", tries: 1 });
    expect(placed).toHaveLength(1);
  });

  it("keeps what the try before came to, where the next finds no agent", async () => {
    await minute(1, provider());
    read = { id: "exec-1", status: "no-answer" };
    await minute(3, provider());
    isThere = false;
    await minute(130, provider());
    expect(await theCall()).toMatchObject({ state: "due", tries: 1, result: "no_answer" });
  });

  it("keeps what the try before came to, and its agent, where our key is refused for the next", async () => {
    await minute(1, provider());
    read = { id: "exec-1", status: "no-answer" };
    await minute(3, provider());
    answer = () => Response.json({ message: "Unauthorized" }, { status: 401 });
    for (const at of [130, 131]) expect(await minute(at, provider())).toMatchObject({ isKeyTaken: false });
    expect(await theCall()).toMatchObject({ state: "due", tries: 1, result: "no_answer" });
    expect(await inUse()).toMatchObject({ live_version: "version-1" });
  });

  const withResults = (...dispositions: readonly object[]) =>
    Response.json({ categories: [{ ...HEARS, dispositions }] });
  it.each<readonly [string, () => Response]>([
    ["no longer asked of it", () => Response.json({ categories: [] })],
    ["asked another way", () => withResults({ ...STOP, id: "d", question: "Was it a good call?" })],
    [
      "asked twice, and the second time another way",
      () => withResults({ ...STOP, id: "d" }, { ...STOP, id: "e", question: "Was it a good call?" }),
    ],
    [
      "asked again another way in a second category of the name",
      () =>
        Response.json({
          categories: [HEARS, { ...HEARS, id: "c", dispositions: [{ ...STOP, id: "e", objective_options: [] }] }],
        }),
    ],
    [
      "in a second category of the name that is not read after every call",
      () => Response.json({ categories: [HEARS, { ...HEARS, id: "c", skip_voicemail: true }] }),
    ],
    ["asked only after a long call", () => Response.json({ categories: [{ ...HEARS, min_duration_s: 60 }] })],
    ["of one the provider no longer has", () => Response.json({ message: "Access denied" }, { status: 403 })],
  ])("waits, its tries unspent, until it would be, where a wish not to be called is %s", async (_what, given) => {
    heard = given;
    for (const at of [1, 2]) await minute(at, provider());
    expect([await theCall(), placed]).toMatchObject([{ state: "due", tries: 0 }, []]);
    // What its calls go by stands: only since when it is not heard is kept.
    expect(await inUse()).toEqual({ agent_id: `${KIND}-agent`, live_version: "version-1" });
    expect(await env.DB.prepare("SELECT not_heard_since FROM call_agents").first("not_heard_since")).toBe(
      after(1).toISOString(),
    );
    heard = () => Response.json({ categories: [HEARS] });
    await minute(3, provider());
    expect(placed).toHaveLength(1);
  });

  it("is placed where the same question is there twice, each as we ask it", async () => {
    heard = () => withResults({ ...STOP, id: "d" }, { ...STOP, id: "e" });
    await minute(1, provider());
    expect(placed).toHaveLength(1);
  });

  const without = (from: object, name: string) =>
    Object.fromEntries(Object.entries(from).filter(([each]) => each !== name));
  it.each<readonly [string, () => Response]>([
    ["question", () => withResults(without({ ...STOP, id: "d" }, "question"))],
    ["objective_options", () => withResults(without({ ...STOP, id: "d" }, "objective_options"))],
    ["is_objective", () => withResults(without({ ...STOP, id: "d" }, "is_objective"))],
    ["model", () => Response.json({ categories: [without(HEARS, "model")] })],
    ["skip_voicemail", () => Response.json({ categories: [without(HEARS, "skip_voicemail")] })],
  ])(
    "waits, its agent as it was, where the provider does not give back the %s, and logs its name",
    async (name, given) => {
      const { lines } = captureLogs();
      heard = given;
      await minute(1, provider());
      expect([await theCall(), placed]).toMatchObject([{ state: "due", tries: 0 }, []]);
      expect(await inUse()).toMatchObject({ live_version: "version-1" });
      expect(lines()).toContainEqual(
        expect.objectContaining({ event: "call_agent_settings_not_given", kind: KIND, settings: [name] }),
      );
    },
  );

  it.each<readonly [string, () => Response, boolean | null]>([
    ["is busy", () => Response.json({ message: "no" }, { status: 429 }), null],
    ["answers in a shape we don't know", () => Response.json({ categories: "?" }), null],
    ["no longer takes our key", () => Response.json({ message: "no" }, { status: 401 }), false],
  ])(
    "waits for the next minute where the provider %s as it is asked of a wish not to be called",
    async (_what, given, isKeyTaken) => {
      heard = given;
      expect(await minute(1, provider())).toMatchObject({ isKeyTaken });
      expect([await theCall(), placed]).toMatchObject([{ state: "due", tries: 0 }, []]);
      expect(await inUse()).toMatchObject({ live_version: "version-1" });
      heard = () => Response.json({ categories: [HEARS] });
      await minute(2, provider());
      expect(placed).toHaveLength(1);
    },
  );

  it("leaves one brought live meanwhile as it is", async () => {
    isThere = false;
    const line = provider();
    const place = line.place.bind(line);
    line.place = async (call) => {
      const answered = await place(call);
      await run("UPDATE call_agents SET live_version = 'version-2'");
      return answered;
    };
    await minute(1, line);
    expect(await inUse()).toMatchObject({ live_version: "version-2" });
    expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
  });

  it("is read by what its version asked, though its placing was never answered and the kind has changed", async () => {
    answer = () => new Response("", { status: 502 });
    await minute(1, provider());
    const before = await kept();
    expect(before).toMatchObject({ kind_id: KIND });
    const old = { finds: [{ key: "bald", name: "Whether they wear a patch", type: "yes_no" as const }] };
    const next = { finds: [{ key: "bald", name: "Whether they want one", type: "yes_no" as const }] };
    await approve(KIND, next);
    await run("UPDATE call_agents SET live_version = 'version-2', kind_version = kind_version + 1");
    await run("UPDATE calls SET state = 'placed', provider_call_id = 'exec-1', ask_at = ?1", after(2).toISOString());
    const nameIn = ({ finds }: typeof old) => [...namesOf({ finds, scorecard: [], never: [] }).answers.keys()][0] ?? "";
    const answers = { [nameIn(old)]: true, [nameIn(next)]: false };
    read = { id: "exec-1", status: "completed", conversation_duration: 9, extracted_data: nested("done", answers) };
    await minute(3, provider());
    expect(await kept()).toEqual({ ...before, answers: JSON.stringify({ bald: true }) });
  });

  it("brings back an answer its kind gained since the flow was published", async () => {
    const finds = [{ key: "best_time", name: "Best time for a visit", type: "time" as const }];
    await approve(KIND, { finds });
    await run("UPDATE call_agents SET kind_version = kind_version + 1");
    await minute(1, provider());
    const asked = namesOf({ finds, scorecard: [], never: [] }).answers.keys().next().value ?? "";
    const extracted_data = nested("done", { [asked]: "16:30" });
    await run("UPDATE calls SET ask_at = ?1", after(2).toISOString());
    read = { id: "exec-1", status: "completed", conversation_duration: 9, extracted_data };
    await minute(3, provider());
    expect(await theCall()).toMatchObject({ result: "done", answers: JSON.stringify({ best_time: "16:30" }) });
  });

  it.each(["opening_en", "opening_hi", "brief"])(
    "is placed to nobody without a first name where its %s says one, as with a script",
    async (part) => {
      const says = { opening_en: "Hello", opening_hi: "नमस्ते", brief: "Ask how it is.", [part]: "नमस्ते {{1}}" };
      await approve(KIND, says);
      await run("UPDATE call_agents SET kind_version = kind_version + 1");
      await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
      await minute(1, provider());
      expect(placed).toEqual([]);
      expect(await theCall()).toMatchObject({ state: "ended", result: "failed" });
    },
  );

  it.each([
    { file: "in use, that its kind picks", id: "lines", replaced: null, isPlaced: false },
    { file: "replaced since its agent was brought in step", id: "lines", replaced: 0, isPlaced: false },
    { file: "replaced before it was", id: "lines", replaced: -10, isPlaced: true },
    { file: "its kind does not pick", id: "another", replaced: null, isPlaced: true },
  ])("is placed to nobody without a first name where a file says one: $file", async ({ id, replaced, isPlaced }) => {
    await approve(KIND, { opening_en: "Hello", opening_hi: "नमस्ते", brief: "Ask how it is.", library: ["lines"] });
    await run("UPDATE call_agents SET kind_version = kind_version + 1, synced_at = ?1", after(-5).toISOString());
    const at = after(-60).toISOString();
    await run(
      `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
       VALUES (?1, 'Lines', 'lines', 'script', 'r', 'neha', ?2, ?2)`,
      id,
      at,
    );
    await run(
      `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at, replaced_at)
       VALUES ('lines-1', ?1, 1, 'script', 'Say: Namaste {{1}}, it is time.', 'h', ?2, NULLIF(?3, ''))`,
      id,
      at,
      replaced === null ? "" : after(replaced).toISOString(),
    );
    await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
    await minute(1, provider());
    expect(placed).toHaveLength(isPlaced ? 1 : 0);
  });
});
