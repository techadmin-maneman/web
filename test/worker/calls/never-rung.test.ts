// A call that rings nobody comes to "Not called", whatever ended it (docs/decisions/0461-what-a-call-is-told.md): what its
// step records, which path a check sends them by, what their own data says of it, and that no team has it to review or to
// count (docs/decisions/0465-calls-reviewed.md). Everyone here is made up.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { STEP_RESULTS } from "../../../src/config/my-data-words.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { aCallOfAKind, KIND, kindSays, type Ringing } from "./a-kind-to-call-by.ts";
import { reviewedOfAll } from "./reviewed-of-all.ts";
import { aCallTo, after, FLOW, PERSON, run, theStep } from "./someone-to-call.ts";

const DAY = 24 * 60;
const [first, , thanks, quiet, end] = FLOW.steps;
/** Thanks where they were not called, and quiet, which says we tried, for the rest. */
const asked = {
  id: "asked",
  kind: "branch",
  paths: [{ when: [{ step: "first", result: "not_called" }], next: "thanks" }],
  otherwise: "quiet",
};
/** The message they come to next; null where their run is over. */
const comesTo = () =>
  env.DB.prepare("SELECT IIF(ended_at IS NULL, on_step, NULL) AS step FROM flow_runs").first("step");

async function due(longest: object = first?.kind === "call" ? first.longest : {}): Promise<Ringing> {
  const line = await aCallOfAKind({}, {});
  const steps = [{ ...first, call_kind: KIND, longest, next: "asked" }, asked, thanks, quiet, end];
  await run("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'credits'", JSON.stringify({ ...FLOW, steps }));
  return line;
}

interface Way {
  /** How long the step waits, where that is not its day. */
  readonly longest?: object;
  readonly ends: (line: Ringing) => unknown;
  /** The minutes looked at after the first. */
  readonly then: readonly number[];
  /** Where their run is over with it, and not with a message still to come. */
  readonly next?: null;
}
const over = [1, DAY, DAY + 1, DAY + 2] as const;
const WAYS: Readonly<Record<string, Way>> = {
  "its kind never has an agent": { ends: () => undefined, then: over },
  "its kind is retired as it waits": {
    ends: () =>
      run("UPDATE call_kinds SET retired_at = ?1, retired_by = 'ops' WHERE id = ?2", after(0).toISOString(), KIND),
    then: over,
  },
  "calling is switched off": { ends: (line) => (line.isOn = false), then: over },
  "our key is refused": {
    ends: (line) => Object.assign(line, { isReady: true, isKeyTaken: false }),
    then: over,
  },
  "its How late is over that afternoon": { longest: { hours: 4 }, ends: () => undefined, then: [239, 240, 241] },
  "the day's hours are over first": { longest: { hours: 9 }, ends: () => undefined, then: [449, 450, 451] },
  "its number is none we may call": {
    ends: (line) => Object.assign(line, { isReady: true, allowlist: ["+919800000001"] }),
    then: [1, 2, 3],
  },
  "it has no words to say": {
    ends: async (line) => {
      line.isReady = true;
      await run("UPDATE flow_versions SET definition = replace(definition, 'Hello from Mane Man', '')");
    },
    then: [1, 2, 3],
  },
  "its opening cannot be read without the name we lack": {
    ends: async (line) => {
      line.isReady = true;
      await kindSays({ opening_en: "Am I speaking with {{1}}?", opening_hi: "Am I speaking with {{1}}?" });
      await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
    },
    then: [1, 2, 3],
  },
  "they ask us to stop": {
    ends: () =>
      env.DB.batch(toldToStop(env.DB, { personId: PERSON, requestId: "r", now: after(1), source: "on_call" })),
    then: [1, 2, 3],
  },
  "their run ends": {
    ends: () => run("UPDATE flow_runs SET ended_at = ?1, outcome = 'done'", after(1).toISOString()),
    then: [1, 2, 3],
    next: null,
  },
};

it.each(Object.entries(WAYS))(
  "comes to not called, with nothing to review or to count, where %s",
  async (_way, { longest, ends, then, next = "thanks" }) => {
    const line = await due(longest);
    line.isReady = false;
    await line.minute(0);
    expect(await theStep()).toEqual({ state: "waiting", result: null });
    await ends(line);
    await run("DELETE FROM flow_events");
    for (const at of then) await line.minute(at);
    expect(line.asked).toEqual([]);
    expect(await theStep()).toEqual({ state: "done", result: "not_called" });
    expect(await comesTo()).toBe(next);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM calls WHERE result IS NOT NULL").first("n")).toBe(0);
    expect(await reviewedOfAll(after(0))).toEqual({ waiting: 0, reviewed: 0, counted: 0 });
    expect(STEP_RESULTS.not_called).toBe("Not called");
  },
);

const stops = () =>
  env.DB.batch(toldToStop(env.DB, { personId: PERSON, requestId: "r", now: after(-1), source: "on_call" }));
it.each<readonly [string, () => Promise<unknown>]>([
  ["asked us to stop", stops],
  ["give up their number", () => run("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1", PERSON)],
  [
    "have a number found to be somebody else's",
    () => aCallTo(PERSON, { state: "ended", result: "wrong_number", seconds: 8 }, after(-DAY)),
  ],
])("comes to not called where they %s before they come to it, and no call is kept", async (_who, before) => {
  const line = await due();
  await before();
  await run("DELETE FROM flow_events");
  for (const at of [0, 1, 2]) await line.minute(at);
  expect(line.asked).toEqual([]);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  expect(await comesTo()).toBe("thanks");
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM calls WHERE flow_id = 'credits'").first("n")).toBe(0);
});

const nobodyTook = { seconds: 0, transcript: [] };
it.each([
  ["it cannot place it", (line: Ringing) => Object.assign(line, { isRefused: true }), "failed"],
  [
    "nobody picks up",
    (line: Ringing) => {
      line.ends({ result: "no_answer", ...nobodyTook });
    },
    "no_answer",
  ],
  [
    "the line is busy",
    (line: Ringing) => {
      line.ends({ result: "busy", ...nobodyTook });
    },
    "busy",
  ],
  [
    "a voicemail does",
    (line: Ringing) => {
      line.ends({ result: "voicemail", ...nobodyTook });
    },
    "voicemail",
  ],
  [
    "it breaks",
    (line: Ringing) => {
      line.ends({ result: "failed", ...nobodyTook });
    },
    "failed",
  ],
  [
    "they talk",
    (line: Ringing) => {
      line.ends({});
    },
    "done",
  ],
] as const)("comes to what the provider says where that was asked, and %s", async (_what, ends, result) => {
  const line = await due();
  await run("UPDATE flow_versions SET definition = json_set(definition, '$.steps[0].tries', 1)");
  if (result === "failed") ends(line);
  await line.minute(0);
  expect(line.asked).toHaveLength(1);
  ends(line);
  await run("DELETE FROM flow_events");
  for (const at of [5, 6]) await line.minute(at);
  expect(await theStep()).toEqual({ state: "done", result });
  // One the provider would not take was never placed, so its week does not count it; one that broke once taken was.
  const counted = line.isRefused ? 0 : 1;
  expect(await reviewedOfAll(after(0))).toEqual({ waiting: result === "done" ? 1 : 0, reviewed: 0, counted });
  expect(await comesTo()).toBe("quiet");
});

it("keeps what the try before came to where the next may not be placed", async () => {
  const line = await due();
  await line.minute(0);
  line.ends({ result: "no_answer", ...nobodyTook });
  await line.minute(5);
  line.allowlist = ["+919800000001"];
  for (const at of [130, 131]) await line.minute(at);
  expect(line.asked).toHaveLength(1);
  expect(await theStep()).toEqual({ state: "done", result: "no_answer" });
  expect(await env.DB.prepare("SELECT state, tries FROM calls").first()).toEqual({ state: "ended", tries: 1 });
});

it("does not where it rang, though no try is left and nobody can say what came of it", async () => {
  const line = await due();
  await line.minute(0);
  expect(line.asked).toHaveLength(1);
  line.isReady = false;
  for (const at of over) await line.minute(at);
  expect(await theStep()).toEqual({ state: "done", result: "nothing_came" });
  expect(await comesTo()).toBe("quiet");
});

it("rings as soon as its kind has an agent, where that is in time", async () => {
  const line = await due();
  line.isReady = false;
  await line.minute(0);
  line.isReady = true;
  await line.minute(10);
  expect(line.asked).toHaveLength(1);
});
