// The key a lost write keeps (packages/web-kit/api.ts), in seeded runs: two writes pressed in any order, several out at
// once, each answered in any order, taken, refused, stopped before its key was read, not found, still running, not
// confirmed by the API itself, or lost. The first of
// a write's presses to be lost keeps its key, and every press after it goes under that key, until an answer to that key
// says what became of it; with none kept, a press has a key of its own. A failure names its seed.

import { afterEach, expect, it, vi } from "vitest";
import { createClient } from "../../../packages/web-kit/api.ts";

interface Paths {
  "/api/auth/otp": {
    parameters: { query?: never; header?: never; path?: never; cookie?: never };
    post: {
      parameters: { query?: never; header?: never; path?: never; cookie?: never };
      requestBody: { content: { "application/json": { mobile: string } } };
      responses: {
        202: { headers: Record<string, unknown>; content: { "application/json": { challenge_id: string } } };
      };
    };
  };
}

const SEEDS = 300;
const STEPS = 40;
const MOBILES = ["9810000001", "9810000002"] as const;
const refusal = (status: number, code: string) =>
  Response.json({ error: { code, request_id: "r", fields: [] } }, { status });
const ANSWERS = {
  taken: () => Response.json({ challenge_id: "c" }, { status: 202 }),
  refused: () => refusal(409, "not_due"),
  stopped: () => refusal(503, "unavailable"),
  "not found": () => refusal(404, "not_found"),
  running: () => refusal(409, "idempotency_in_progress"),
  unconfirmed: () => refusal(504, "unconfirmed"),
  lost: () => null,
};
type How = keyof typeof ANSWERS;
const HOWS = Object.keys(ANSWERS) as How[];
const reached = {
  ...{ taken: 0, refused: 0, stopped: 0, "not found": 0, running: 0, unconfirmed: 0, lost: 0 },
  "another's key left alone": 0,
};

interface Out {
  readonly mobile: string;
  readonly key: string;
  /** Whether it went under a key kept of one lost, so an answer from before its key was read says nothing. */
  readonly wasLost: boolean;
  readonly end: (answer: Response | null) => void;
  answer: Promise<unknown>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "keeps the first lost one's key, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const oneOf = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    const out: Out[] = [];
    const used = new Set<string>();
    /** By mobile, the key of the first lost whose end is not known yet. */
    const kept = new Map<string, string>();
    const did: string[] = [];
    /** What was pressed until a key broke the rule: thrown in the fake, it would pass for a lost answer. */
    const wrong: string[] = [];
    vi.stubGlobal(
      "fetch",
      (_url: string, init: RequestInit) =>
        new Promise<Response>((give, lose) => {
          const { mobile } = JSON.parse(init.body as string) as { mobile: string };
          const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
          const owed = kept.get(mobile);
          if (owed === undefined ? used.has(key) : key !== owed) wrong.push(did.join("; "));
          used.add(key);
          const end = (answer: Response | null) => {
            if (answer === null) lose(new TypeError("lost"));
            else give(answer);
          };
          out.push({ mobile, key, wasLost: owed !== undefined, end, answer: Promise.resolve() });
        }),
    );
    const api = createClient<Paths, "not_due">({ keyWrites: true });

    for (let step = 0; step < STEPS; step += 1) {
      if (out.length === 0 || (out.length < 5 && next() < 0.5)) {
        const mobile = oneOf(MOBILES);
        const sends = out.length;
        did.push(`pressed ${mobile}`);
        const answer = api.post("/api/auth/otp", { body: { mobile } });
        const sent = out.at(-1);
        // The last write pressed again while it is out shares its answer, and is not sent.
        if (out.length > sends && sent !== undefined) sent.answer = answer;
        continue;
      }
      const [one] = out.splice(Math.floor(next() * out.length), 1);
      if (one === undefined) continue;
      const how = oneOf(HOWS);
      reached[how] += 1;
      did.push(`${one.mobile} ${how}`);
      one.end(ANSWERS[how]());
      await one.answer;
      const isLost = how === "lost" || how === "running" || how === "unconfirmed";
      const isUnknown = isLost || (how === "stopped" && one.wasLost);
      const owed = kept.get(one.mobile);
      if (owed !== undefined && owed !== one.key) reached["another's key left alone"] += 1;
      else if (isUnknown) kept.set(one.mobile, one.key);
      // Not found may be a chat now beyond reach: it says nothing of a write lost before it.
      else if (how !== "not found" || !one.wasLost) kept.delete(one.mobile);
    }
    for (const each of out) each.end(ANSWERS.taken());
    await Promise.all(out.map(({ answer }) => answer));
    expect(wrong).toEqual([]);
  },
);

it("reaches every answer the runs are for", () => {
  for (const [how, times] of Object.entries(reached)) expect(times, how).toBeGreaterThan(50);
});
