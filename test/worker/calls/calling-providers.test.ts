// Whoever places the calls (src/providers/calling/), asked the same of two of them.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { CALL_RESULTS, type CallResult } from "../../../src/policy/calls.ts";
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
});
