// The same calls on two providers: ours, answered here in its own words, and a made-up one with words of its own. What
// a test asks of one it asks of the other, so nothing outside src/providers/calling/ can lean on whichever is in use.

import { vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import type { CallResult } from "../../../src/policy/calls.ts";
import { createBolnaCalling } from "../../../src/providers/calling/bolna.ts";
import type { CallingProvider, CallNow, CallToPlace, Turn } from "../../../src/providers/calling/index.ts";

/** How a call ended, as the test says it. */
export interface Ending {
  readonly result: CallResult;
  readonly seconds?: number;
  readonly said?: readonly Turn[];
  readonly note?: string;
  readonly answers?: Readonly<Record<string, unknown>>;
}

export interface Line {
  readonly provider: CallingProvider;
  /** Every call that was asked for, whatever was answered. */
  readonly asked: Pick<CallToPlace, "reference" | "mobileE164" | "script" | "language">[];
  /**
   * What placing a call is answered with from now on: `lost` is placed, and the answer never comes. `key` is our key no
   * longer taken.
   */
  answers: "placed" | "refused" | "lost" | "key";
  /** The provider's ID of the call with a reference. */
  readonly idOf: (reference: string) => string;
  readonly ends: (reference: string, ending: Ending) => void;
  /** What the provider would post to us about it. */
  readonly posts: (reference: string) => unknown;
}

/** One agent, for a step that names no kind. */
export const ANY_KIND = () =>
  Promise.resolve(
    [null as unknown as string, "demo_booking"].map((kind) => ({
      ...{ kind, id: "an-agent", version: "a-version", kindVersion: 1 },
    })),
  );

const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * "nested `category → extraction name → result object`", and "`subjective` and `objective` are always JSON strings"
 * (https://www.bolna.ai/docs/migrating-to-extractions/overview.md). `result` is an option of ours, or a word that is not.
 * The person themselves spoke, unless the answers say who did.
 */
export const nested = (result: string, answers: Readonly<Record<string, unknown>> = {}) => {
  const found = (objective: string | null, subjective: string | null) => ({
    subjective,
    objective,
    confidence: 0.92,
    confidence_label: "High",
    reasoning_subjective: null,
    reasoning_objective: null,
    validation: null,
    status: "completed",
    status_reason: null,
  });
  return {
    General: { "Call Summary": { subjective: "Its own, and none of ours" } },
    result: { result: found(result, null) },
    answers: {
      who_spoke: found("them", null),
      ...Object.fromEntries(
        Object.entries(answers).map(([key, given]) => [
          key,
          typeof given === "boolean" ? found(String(given), null) : found(null, String(given)),
        ]),
      ),
    },
  };
};

const inItsWords = ({ result, seconds = 0, said = [], note, answers = {} }: Ending) => ({
  status: { no_answer: "no-answer", busy: "busy", failed: "error" }[result as string] ?? "completed",
  conversation_duration: seconds,
  termination_reason: result === "voicemail" ? "voicemail_reached" : null,
  transcript: said.map((turn) => `${turn.who === "person" ? "user" : "assistant"}: ${turn.said}`).join("\n"),
  summary: note ?? null,
  answered_by_voice_mail: result === "voicemail",
  extracted_data: nested(result, answers),
});

function ours(): Line {
  const held = new Map<string, Record<string, unknown>>();
  const line: Omit<Line, "provider"> = {
    asked: [],
    answers: "placed",
    idOf: (reference) => `exec-${reference}`,
    ends: (reference, ending) =>
      void held.set(`exec-${reference}`, { ...held.get(`exec-${reference}`), ...inItsWords(ending) }),
    posts: (reference) => held.get(`exec-${reference}`),
  };
  const answer: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    if (pathname !== "/call")
      return json(held.get(decodeURIComponent(pathname.replace("/executions/", ""))) ?? {}, 200);
    const body = await request.json<{
      recipient_phone_number: string;
      user_data: Record<string, string>;
      agent_data: { language: string };
    }>();
    const { reference = "", script = "" } = body.user_data;
    const { language } = body.agent_data;
    line.asked.push({
      reference,
      script,
      mobileE164: body.recipient_phone_number,
      language: language === "hi" ? "hi" : "en",
    });
    if (line.answers === "refused") return json({ message: "no" }, 400);
    if (line.answers === "key") return json({ message: "no" }, 401);
    const id = line.idOf(reference);
    held.set(id, { id, status: "queued", context_details: { recipient_data: { reference } } });
    if (line.answers === "lost") throw new DOMException("late", "TimeoutError");
    return json({ execution_id: id });
  };
  const provider = createBolnaCalling(
    { apiKey: "a-key", fromNumber: null },
    { fetch: vi.fn(answer), log: createLogger(), agents: ANY_KIND },
  );
  // Its steps name no kind, so any agent will do; ./agents-in-use.test.ts has those that must be ready.
  provider.kindsReady = () => Promise.resolve(null);
  return Object.assign(line, { provider });
}

function madeUp(): Line {
  const held = new Map<string, { readonly reference: string; now: CallNow }>();
  const line: Omit<Line, "provider"> = {
    asked: [],
    answers: "placed",
    idOf: (reference) => `sparrow/${reference}`,
    ends: (reference, { result, seconds = 0, said = [], note = null, answers = {} }) =>
      void held.set(`sparrow/${reference}`, {
        reference,
        now: {
          state: "ended",
          reference,
          result,
          seconds,
          transcript: said,
          note,
          answers,
          spoke: "them",
          scored: { lines: {}, broken: [] },
        },
      }),
    posts: (reference) => ({ bird: `sparrow/${reference}`, ref: reference }),
  };
  const provider: CallingProvider = {
    name: "sparrow",
    kindsReady: () => Promise.resolve(null),
    hearsStop: () => Promise.resolve({ state: "yes" }),
    place: ({ reference, mobileE164, script, language }) => {
      line.asked.push({ reference, mobileE164, script, language });
      if (line.answers === "refused") return Promise.resolve({ state: "refused", code: "NO" });
      if (line.answers === "key") return Promise.resolve({ state: "key_refused" });
      held.set(line.idOf(reference), { reference, now: { state: "under_way" } });
      return Promise.resolve(
        line.answers === "lost"
          ? { state: "unknown" }
          : { state: "placed", id: line.idOf(reference), kindVersion: null },
      );
    },
    placeTry: () => Promise.reject(new Error("no try is rung here")),
    find: () => Promise.resolve([]),
    heard: () => Promise.resolve({ calls: [], unread: 0, hasMore: false }),
    stop: () => Promise.resolve(false),
    read: (id) => Promise.resolve(held.get(id)?.now ?? { state: "unread" }),
    newsOf: (body) => {
      const { bird, ref } = body as { readonly bird?: string; readonly ref?: string };
      return bird === undefined ? null : { id: bird, reference: ref ?? null };
    },
  };
  return Object.assign(line, { provider });
}

export const LINES = [
  ["ours", ours],
  ["a made-up one", madeUp],
] as const satisfies readonly (readonly [string, () => Line])[];
