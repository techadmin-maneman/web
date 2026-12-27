// Whoever places the calls (src/providers/calling/), asked the same of two of them.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import type { ReadFor } from "../../../src/policy/call-agents.ts";
import { CALL_RESULTS, type CallResult } from "../../../src/policy/calls.ts";
import { namesOf } from "../../../src/providers/calling/bolna-questions.ts";
import { createBolnaCalling } from "../../../src/providers/calling/bolna.ts";
import { ANY_KIND, LINES, nested } from "./two-providers.ts";

beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});

const CALL = {
  reference: "call-1.1",
  kind: null,
  firstName: "Karan",
  mobileE164: "+919810000001",
  language: "en",
  script: "Hello",
  asks: [],
  about: '- First name: "Karan"',
} as const;
const spoken: ReadonlySet<CallResult> = new Set(CALL_RESULTS.slice(0, 5));

describe.each(LINES)("calls placed by %s", (_name, line) => {
  it("gives a call our reference, and knows it under way", async () => {
    const { provider, asked, idOf } = line();
    expect(await provider.place(CALL)).toMatchObject({ state: "placed", id: idOf(CALL.reference) });
    expect(asked).toEqual([{ reference: "call-1.1", mobileE164: "+919810000001", script: "Hello", language: "en" }]);
    expect(await provider.read(idOf(CALL.reference), null)).toEqual({ state: "under_way" });
  });

  it.each(CALL_RESULTS)("tells that a call came to %s", async (result) => {
    const { provider, idOf, ends } = line();
    await provider.place(CALL);
    ends(CALL.reference, { result, seconds: spoken.has(result) ? 48 : 0 });
    expect(await provider.read(idOf(CALL.reference), null)).toMatchObject({
      state: "ended",
      reference: "call-1.1",
      result,
    });
  });

  it("gives what was said by turns, the note and the answers", async () => {
    const { provider, idOf, ends } = line();
    await provider.place(CALL);
    const said = [
      { who: "assistant", said: "Hello, is this a good time?" },
      { who: "person", said: "Yes: go on" },
    ] as const;
    ends(CALL.reference, { result: "done", seconds: 30, said, note: "Wants a demo.", answers: { wears: true } });
    expect(await provider.read(idOf(CALL.reference), null)).toMatchObject({
      seconds: 30,
      transcript: said,
      note: "Wants a demo.",
      answers: { wears: expect.anything() as unknown },
    });
  });

  it("says a refusal from an answer that never came", async () => {
    const lost = line();
    lost.answers = "lost";
    expect(await lost.provider.place(CALL)).toEqual({ state: "unknown" });
    const refused = line();
    refused.answers = "refused";
    expect(await refused.provider.place(CALL)).toMatchObject({ state: "refused" });
    const keyless = line();
    keyless.answers = "key";
    expect(await keyless.provider.place(CALL)).toEqual({ state: "key_refused" });
  });

  it("reads which call a message is about, and nothing from one that names none", async () => {
    const { provider, idOf, posts } = line();
    await provider.place(CALL);
    expect(provider.newsOf(posts(CALL.reference))).toEqual({ id: idOf(CALL.reference), reference: "call-1.1" });
    expect(provider.newsOf({ hello: "there" })).toBeNull();
  });
});

describe("our own provider", () => {
  const [[, ours]] = LINES;

  it("does not take a call completed with nobody speaking, or with no result named, as done", async () => {
    const { provider, idOf, ends } = ours();
    await provider.place(CALL);
    ends(CALL.reference, { result: "done", seconds: 0 });
    expect(await provider.read(idOf(CALL.reference), null)).toMatchObject({ result: "no_answer" });
    ends(CALL.reference, { result: "a thing it made up" as CallResult, seconds: 20 });
    expect(await provider.read(idOf(CALL.reference), null)).toMatchObject({ result: "failed", seconds: 20 });
  });

  const readAs = (execution: Readonly<Record<string, unknown>>, asked: ReadFor | null = null) => {
    const fetch = vi.fn(() => Promise.resolve(Response.json({ id: "exec-1", ...execution })));
    const deps = { fetch, log: createLogger(), agents: ANY_KIND };
    return createBolnaCalling({ apiKey: "a-key", fromNumber: null }, deps).read("exec-1", asked);
  };

  it.each(["completed", "no-answer", "busy", "failed", "canceled", "stopped", "error", "balance-low"])(
    "takes a call %s as over",
    async (status) => {
      expect(await readAs({ status, conversation_duration: 0 })).toMatchObject({ state: "ended" });
    },
  );

  // "prepared: Intermediate": https://www.bolna.ai/docs/api-reference/errors.md
  it("takes a call only just prepared as under way", async () => {
    expect(await readAs({ status: "prepared" })).toEqual({ state: "under_way" });
  });

  // Taken for the end of a call still going on, it would be placed again.
  it("does not take a status it does not know as the end of a call", async () => {
    expect(await readAs({ status: "on-hold", conversation_duration: 0 })).toEqual({ state: "unread" });
  });

  const STOP = { extracted_data: nested("asked_not_to_be_called") };

  it.each([
    ["with no length given", { status: "completed", transcript: "user: Do not call me again" }],
    ["on a call that then broke", { status: "error", conversation_duration: 40 }],
    ["on one that failed", { status: "failed", conversation_duration: 40 }],
    ["on one it took for voicemail", { status: "completed", termination_reason: "voicemail_reached" }],
  ])("keeps a wish not to be called, said %s", async (_when, execution) => {
    expect(await readAs({ ...execution, ...STOP })).toMatchObject({ result: "asked_not_to_be_called" });
  });

  it("takes them to have spoken where no length is given and the transcript has them", async () => {
    const spoke = { status: "completed", transcript: "assistant: Hello\nuser: Yes?" };
    expect(await readAs({ ...spoke, extracted_data: nested("done") })).toMatchObject({
      result: "done",
      seconds: 1,
    });
    expect(await readAs(spoke)).toMatchObject({ result: "failed", seconds: 1 });
    expect(await readAs({ status: "completed" })).toMatchObject({ result: "no_answer", seconds: 0 });
  });

  // Taken for nobody there, they would be rung again, whatever it was they asked.
  it("takes them to have spoken where the result named is none of ours", async () => {
    const said = { status: "completed", extracted_data: nested("do_not_call") };
    expect(await readAs(said)).toMatchObject({ result: "failed", seconds: 1 });
    expect(await readAs({ ...said, conversation_duration: 12 })).toMatchObject({ result: "failed", seconds: 12 });
  });

  // Care call them: rung again, whatever they asked would be lost.
  it.each([
    ["no-answer", "no_answer", {}],
    ["busy", "busy", {}],
    ["completed", "voicemail", { termination_reason: "voicemail_reached" }],
  ])("takes a call %s where they spoke and the result is none of ours as answered", async (status, plain, how) => {
    const spoke = { status, ...how, transcript: "assistant: Hello\nuser: Not now" };
    const unknown = { extracted_data: nested("rang_off") };
    expect(await readAs({ ...spoke, ...unknown })).toMatchObject({ result: "failed", seconds: 1 });
    // A greeting may read as their words, and a word of the agent's as a talk: neither alone is one.
    expect(await readAs(spoke)).toMatchObject({ result: plain });
    expect(await readAs({ ...spoke, ...unknown, transcript: "assistant: Hello" })).toMatchObject({ result: plain });
  });

  it("takes the flat shape it gave before, or any other not known, as not known", async () => {
    const spoke = { status: "completed", conversation_duration: 20, transcript: "user: Yes" };
    for (const extracted_data of [
      { result: "done", answers: { wears: true } },
      "text",
      null,
      { result: { result: 4 } },
    ])
      expect(await readAs({ ...spoke, extracted_data })).toMatchObject({ result: "failed", seconds: 20, answers: {} });
  });

  // "status: skipped" and "validation": https://www.bolna.ai/docs/prompting/extraction-output.md
  it("leaves out an answer skipped, empty or not of its form, and keeps the others", async () => {
    const one = (given: object) => ({
      objective: null,
      subjective: null,
      validation: null,
      status: "completed",
      ...given,
    });
    const answers = {
      moves: one({ objective: "true" }),
      day: one({ subjective: "2026-10-09", validation: { is_valid: true, expected_type: "regex" } }),
      time: one({ subjective: "in the evening", validation: { is_valid: false, expected_type: "regex" } }),
      skipped: one({ objective: "Price", status: "skipped", status_reason: "no_user_turn" }),
      later: one({ objective: "Price", status: "timed_out" }),
      before: { objective: null, subjective: "Said before there was a status" },
      empty: one({ subjective: "" }),
      none: one({ subjective: "null" }),
      odd: 7,
    };
    const extracted_data = { ...nested("done"), answers };
    expect(await readAs({ status: "completed", conversation_duration: 20, extracted_data })).toMatchObject({
      result: "done",
    });
    const read = await readAs({ status: "completed", conversation_duration: 20, extracted_data });
    const before = "Said before there was a status";
    expect(read).toHaveProperty("answers", { moves: "true", day: "2026-10-09", before });
  });

  it("reads the first name they gave as it was heard, and none where it is empty or of another key", async () => {
    const named = (key: string, given: string) => {
      const answers = { [key]: { objective: null, subjective: given, status: "completed" } };
      return readAs({ status: "completed", conversation_duration: 20, extracted_data: { ...nested("done"), answers } });
    };
    expect(await named("their_name", "Kabir")).toMatchObject({ saidName: "Kabir", answers: {} });
    expect(await named("their_name", "")).toMatchObject({ saidName: null });
    expect(await named("name", "Kabir")).toMatchObject({ saidName: null });
  });

  it.each([
    ["them", "them"],
    ["somebody_else", "somebody_else"],
    ["not_known", null],
    ["the wife", null],
    ["", null],
  ])("reads who spoke: %s", async (given, spoke) => {
    const answers = { who_spoke: { objective: given, subjective: null, status: "completed" } };
    const extracted_data = { ...nested("done"), answers };
    expect(await readAs({ status: "completed", conversation_duration: 20, extracted_data })).toMatchObject({ spoke });
    expect(await readAs({ status: "completed", conversation_duration: 20 })).toMatchObject({ spoke: null });
  });

  describe("a call read by the questions of the version it went on", () => {
    const line = (key: string, yes_when = "It did") => ({ key, question: `Was it ${key}?`, yes_when });
    const asked: ReadFor = {
      finds: [{ key: "well", name: "All well", type: "yes_no" }],
      scorecard: [line("facts_right"), line("asked_to_book"), line("sounded_natural")],
      never: ["Said a price", "Claimed a cure", "Sold"],
    };
    const [well = ""] = namesOf(asked).answers.keys();
    const [facts = "", booked = "", natural = ""] = namesOf(asked).lines.keys();
    const [price = "", cure = "", sold = ""] = namesOf(asked).rules.keys();
    const one = (objective: string | null) => ({ objective, subjective: null, status: "completed" });

    it("has each line by its key, and the rules it broke by their place", async () => {
      const score = {
        [facts]: one("yes"),
        [booked]: one("partly"),
        [natural]: one("splendid"),
        [price]: one("false"),
        [sold]: one("true"),
        [cure]: one("true"),
      };
      const extracted_data = { ...nested("done"), score };
      expect(await readAs({ status: "completed", extracted_data }, asked)).toMatchObject({
        scored: {
          lines: { facts_right: "yes", asked_to_book: "partly", sounded_natural: "not_known" },
          broken: [1, 2],
        },
      });
    });

    it("leaves out what the version after it asks, be it under the same key or in the same place", async () => {
      const after: ReadFor = {
        finds: [{ key: "well", name: "Any trouble", type: "yes_no" }],
        scorecard: [line("facts_right", "It said nothing wrong")],
        never: ["Claimed to be a person"],
      };
      const { answers, lines, rules } = namesOf(after);
      const extracted_data = {
        ...nested("done"),
        answers: {
          [well]: one("true"),
          ...Object.fromEntries([...answers.keys()].map((name) => [name, one("false")])),
        },
        score: {
          [facts]: one("yes"),
          ...Object.fromEntries([...lines.keys()].map((name) => [name, one("no")])),
          [price]: one("false"),
          ...Object.fromEntries([...rules.keys()].map((name) => [name, one("true")])),
        },
      };
      const call = { status: "completed", conversation_duration: 20, extracted_data };
      expect(await readAs(call, asked)).toMatchObject({
        answers: { well: "true" },
        scored: { lines: { facts_right: "yes" }, broken: [] },
      });
      expect(await readAs(call, after)).toMatchObject({
        answers: { well: "false" },
        scored: { lines: { facts_right: "no" }, broken: [0] },
      });
      // With no version known, an answer asked in two ways is nobody's.
      expect(await readAs(call)).toMatchObject({ answers: {}, scored: { lines: {}, broken: [] } });
    });
  });

  it("reads voicemail from its own field too, and keeps no note where none was made", async () => {
    // https://www.bolna.ai/docs/migrating-to-extractions/overview.md, "Calls with no user speech"
    const summary = "Summary not generated as there was no user turn";
    expect(await readAs({ status: "completed", answered_by_voice_mail: true, summary })).toMatchObject({
      result: "voicemail",
      note: null,
    });
  });

  it("places a call by its kind's agent, on the version live, and none where the kind has no agent", async () => {
    const sent: unknown[] = [];
    const fetch = vi.fn((_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(init?.body as string));
      return Promise.resolve(Response.json({ execution_id: "exec-1" }));
    });
    const agents = () =>
      Promise.resolve([{ kind: "service_due", id: "agent-1", version: "version-4", kindVersion: 3 }]);
    const provider = createBolnaCalling({ apiKey: "a-key", fromNumber: null }, { fetch, log: createLogger(), agents });
    expect(await provider.kindsReady()).toEqual(["service_due"]);
    expect(await provider.place({ ...CALL, kind: "demo_booking" })).toEqual({ state: "no_agent", missing: null });
    expect(sent).toEqual([]);
    expect(await provider.place({ ...CALL, kind: "service_due", language: "hi" })).toEqual({
      state: "placed",
      id: "exec-1",
      kindVersion: 3,
    });
    expect(sent).toMatchObject([
      {
        agent_id: "agent-1",
        agent_version_id: "version-4",
        agent_data: { language: "hi" },
        user_data: { first_name: "Karan", about: CALL.about },
      },
    ]);
  });

  it("rings a try by the version named, whatever is live, and says where that is gone", async () => {
    const sent: unknown[] = [];
    let status = 200;
    const fetch = vi.fn((_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(init?.body as string));
      return Promise.resolve(Response.json({ execution_id: "exec-2" }, { status }));
    });
    const agents = () => Promise.reject(new Error("a try asks for no agent in use"));
    const provider = createBolnaCalling({ apiKey: "a-key", fromNumber: null }, { fetch, log: createLogger(), agents });
    const tried = { id: "agent-1", version: "version-5" };
    expect(await provider.placeTry(CALL, tried)).toEqual({ state: "placed", id: "exec-2" });
    expect(sent).toMatchObject([{ agent_id: "agent-1", agent_version_id: "version-5" }]);
    for (const [code, state] of [
      [404, "gone"],
      [401, "key_refused"],
      [400, "refused"],
      [500, "unknown"],
    ] as const) {
      status = code;
      expect(await provider.placeTry(CALL, tried)).toMatchObject({ state });
    }
  });
});
