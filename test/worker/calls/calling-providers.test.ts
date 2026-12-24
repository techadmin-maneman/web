// Whoever places the calls (src/providers/calling/), asked the same of two of them.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { CALL_RESULTS, type CallResult } from "../../../src/policy/calls.ts";
import { createBolnaCalling } from "../../../src/providers/calling/bolna.ts";
import { LINES } from "./two-providers.ts";

beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});

const CALL = { reference: "call-1.1", mobileE164: "+919810000001", language: "en", script: "Hello", asks: [] } as const;
const spoken: ReadonlySet<CallResult> = new Set(CALL_RESULTS.slice(0, 5));

describe.each(LINES)("calls placed by %s", (_name, line) => {
  it("gives a call our reference, and knows it under way", async () => {
    const { provider, asked, idOf } = line();
    expect(await provider.place(CALL)).toEqual({ state: "placed", id: idOf(CALL.reference) });
    expect(asked).toEqual([{ reference: "call-1.1", mobileE164: "+919810000001", script: "Hello", language: "en" }]);
    expect(await provider.read(idOf(CALL.reference))).toEqual({ state: "under_way" });
  });

  it.each(CALL_RESULTS)("tells that a call came to %s", async (result) => {
    const { provider, idOf, ends } = line();
    await provider.place(CALL);
    ends(CALL.reference, { result, seconds: spoken.has(result) ? 48 : 0 });
    expect(await provider.read(idOf(CALL.reference))).toMatchObject({ state: "ended", reference: "call-1.1", result });
  });

  it("gives what was said by turns, the note and the answers", async () => {
    const { provider, idOf, ends } = line();
    await provider.place(CALL);
    const said = [
      { who: "assistant", said: "Hello, is this a good time?" },
      { who: "person", said: "Yes: go on" },
    ] as const;
    ends(CALL.reference, { result: "done", seconds: 30, said, note: "Wants a demo.", answers: { wears: true } });
    expect(await provider.read(idOf(CALL.reference))).toMatchObject({
      seconds: 30,
      transcript: said,
      note: "Wants a demo.",
      answers: { wears: true },
    });
  });

  it("says a refusal from an answer that never came", async () => {
    const lost = line();
    lost.answers = "lost";
    expect(await lost.provider.place(CALL)).toEqual({ state: "unknown" });
    const refused = line();
    refused.answers = "refused";
    expect(await refused.provider.place(CALL)).toMatchObject({ state: "refused" });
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
    expect(await provider.read(idOf(CALL.reference))).toMatchObject({ result: "no_answer" });
    ends(CALL.reference, { result: "a thing it made up" as CallResult, seconds: 20 });
    expect(await provider.read(idOf(CALL.reference))).toMatchObject({ result: "failed", seconds: 20 });
  });

  const readAs = (execution: Readonly<Record<string, unknown>>) => {
    const fetch = vi.fn(() => Promise.resolve(Response.json({ id: "exec-1", ...execution })));
    const settings = { apiKey: "a-key", agentId: "an-agent", fromNumber: null };
    return createBolnaCalling(settings, { fetch, log: createLogger() }).read("exec-1");
  };

  it.each(["completed", "no-answer", "busy", "failed", "canceled", "stopped", "error", "balance-low"])(
    "takes a call %s as over",
    async (status) => {
      expect(await readAs({ status, conversation_duration: 0 })).toMatchObject({ state: "ended" });
    },
  );

  // Taken for the end of a call still going on, it would be placed again.
  it("does not take a status it does not know as the end of a call", async () => {
    expect(await readAs({ status: "on-hold", conversation_duration: 0 })).toEqual({ state: "unread" });
  });

  const STOP = { extracted_data: { result: "asked_not_to_be_called" } };

  it.each([
    ["with no length given", { status: "completed", transcript: "user: Do not call me again" }],
    ["on a call that then broke", { status: "error", conversation_duration: 40 }],
    ["on one that failed", { status: "failed", conversation_duration: 40 }],
    ["on one it took for voicemail", { status: "completed", termination_reason: "voicemail_detected" }],
  ])("keeps a wish not to be called, said %s", async (_when, execution) => {
    expect(await readAs({ ...execution, ...STOP })).toMatchObject({ result: "asked_not_to_be_called" });
  });

  it("takes them to have spoken where no length is given and the transcript has them", async () => {
    const spoke = { status: "completed", transcript: "assistant: Hello\nuser: Yes?" };
    expect(await readAs({ ...spoke, extracted_data: { result: "done" } })).toMatchObject({
      result: "done",
      seconds: 1,
    });
    expect(await readAs(spoke)).toMatchObject({ result: "failed", seconds: 1 });
    expect(await readAs({ status: "completed" })).toMatchObject({ result: "no_answer", seconds: 0 });
  });

  // Taken for nobody there, they would be rung again, whatever it was they asked.
  it("takes them to have spoken where the result named is none of ours", async () => {
    const said = { status: "completed", extracted_data: { result: "do_not_call" } };
    expect(await readAs(said)).toMatchObject({ result: "failed", seconds: 1 });
    expect(await readAs({ ...said, conversation_duration: 12 })).toMatchObject({ result: "failed", seconds: 12 });
  });

  // Care call them: rung again, whatever they asked would be lost.
  it.each([
    ["no-answer", "no_answer", {}],
    ["busy", "busy", {}],
    ["completed", "voicemail", { termination_reason: "voicemail_detected" }],
  ])("takes a call %s where they spoke and the result is none of ours as answered", async (status, plain, how) => {
    const spoke = { status, ...how, transcript: "assistant: Hello\nuser: Not now" };
    const unknown = { extracted_data: { result: "rang_off" } };
    expect(await readAs({ ...spoke, ...unknown })).toMatchObject({ result: "failed", seconds: 1 });
    // A greeting may read as their words, and a word of the agent's as a talk: neither alone is one.
    expect(await readAs(spoke)).toMatchObject({ result: plain });
    expect(await readAs({ ...spoke, ...unknown, transcript: "assistant: Hello" })).toMatchObject({ result: plain });
  });
});
