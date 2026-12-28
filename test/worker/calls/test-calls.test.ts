// A call's words tried on one of the team (src/domain/calls/test-calls.ts), with the provider faked: who is rung and
// with what, when nobody is, and what is read back of it. Everybody in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { newsOfCall } from "../../../src/domain/calls/calls.ts";
import { DETAILS } from "../../../src/policy/call-kinds.ts";
import { approve as approveKind } from "./made-up-agents.ts";
import { reviewedOfAll } from "./reviewed-of-all.ts";
import { placeTestCall, readTestCall, staffFirstName } from "../../../src/domain/calls/test-calls.ts";
import { callWordings, setCallWords } from "../../../src/domain/flows/call-wordings.ts";
import { approveCallWords } from "../../../src/domain/flows/call-words-in-flow.ts";
import { createLogger } from "../../../src/log.ts";
import type { CallWords } from "../../../src/policy/flows.ts";
import type {
  AgentInUse,
  CallingProvider,
  CallNow,
  CallToPlace,
  StopHeard,
} from "../../../src/providers/calling/index.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aPerson } from "../fixtures/index.ts";

const AT = { flow: "credits", step: "first_call" };
const NEHA = "neha.kapoor@maneman.test";
const MOBILE = "+919810004417";
const OTHER = "+919810004418";
const WORDS: CallWords = {
  script: { en: "Hello {{1}}, is now a good time?", hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?" },
  asks: [
    { key: "wants_demo", name: "Wants a demo", type: "yes_no" },
    { key: "day", name: "Day that suits", type: "day" },
  ],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
};
const ASHA = { actor: { kind: "staff", id: "asha.nair@maneman.test" }, requestId: "made-up", now: NOW } as const;

let rung: CallToPlace[];
let reads: number;
/** The kinds asked of whether a wish not to be called would be heard, and the answer. */
let askedOf: string[];
let heard: StopHeard;
let now: CallNow;
let placed: Awaited<ReturnType<CallingProvider["place"]>>;

const provider: CallingProvider = {
  name: "bolna",
  kindsReady: () => Promise.resolve(null),
  hearsStop: (kind) => {
    askedOf.push(kind);
    return Promise.resolve(heard);
  },
  place: (call) => {
    rung.push(call);
    return Promise.resolve(placed);
  },
  placeTry: () => Promise.reject(new Error("no try is rung here")),
  find: () => Promise.resolve([]),
  heard: () => Promise.resolve({ calls: [], unread: 0, hasMore: false }),
  stop: () => Promise.resolve(false),
  read: () => {
    reads += 1;
    return Promise.resolve(now);
  },
  newsOf: () => null,
};

const AGENT: AgentInUse = { kind: "demo_booking", id: "agent-1", version: "1", kindVersion: 1 };
const newest = async () => {
  const { draft, approved } = await callWordings(env.DB, AT);
  return (draft ?? approved)?.revision ?? null;
};
const write = async (words: CallWords) => {
  expect(await setCallWords(env.DB, { ...AT, words, revision: await newest() }, ASHA)).toEqual({ outcome: "set" });
};
const approve = async () => {
  expect(await approveCallWords(env.DB, { ...AT, revision: (await newest()) ?? "" }, ASHA)).toEqual({
    outcome: "done",
  });
};

const context = { db: env.DB, provider, settings: { allowlist: [] }, log: createLogger({}) };
const ring = async (changes: object = {}, given: object = {}) =>
  placeTestCall(
    { ...context, ...given },
    { ...AT, to: NEHA, language: "en", revision: (await newest()) ?? crypto.randomUUID(), ...changes },
    ASHA,
  );
const ended = (reference: string | null, rest: object = {}): CallNow => ({
  state: "ended",
  reference,
  result: "done",
  seconds: 108,
  transcript: [{ who: "assistant", said: "Hello Neha, is now a good time?" }],
  note: " Wants a demo on Saturday. ",
  answers: { wants_demo: true, day: "Saturday" },
  scored: { lines: {}, broken: [] },
  ...rest,
});
const readBack = (at = AT) => readTestCall({ db: env.DB, provider }, { ...at, call: "call-1" });
const countOf = (table: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n");
const aClient = (mobile: string) => aPerson({ id: "p-client", mobile_e164: mobile });

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  rung = [];
  reads = 0;
  askedOf = [];
  heard = { state: "yes" };
  now = { state: "under_way" };
  placed = { state: "placed", id: "call-1", kindVersion: null };
  await env.DB.prepare(
    "INSERT INTO staff (email, active, added_by, added_at, mobile_e164) VALUES (?1, 1, 'owner', ?2, ?3)",
  )
    .bind(NEHA, NOW.toISOString(), MOBILE)
    .run();
  await write(WORDS);
  await approve();
});

describe("a test of a call", () => {
  it("is told every detail its kind picks, of somebody made up and nobody's client", async () => {
    await approveKind("service_due", { told: DETAILS });
    await env.DB.prepare(
      `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version)
       SELECT kind_id, 'bolna', 'an-agent', 'live', MAX(version) FROM call_kind_versions WHERE kind_id = 'service_due'`,
    ).run();
    await write({ ...WORDS, call_kind: "service_due" });
    await approve();
    await ring();
    const about = rung[0]?.about ?? "";
    expect(about.match(/^- /gm)).toHaveLength(DETAILS.length);
    expect(about).not.toContain("not known");
    expect(about).toContain('- First name: "Neha"');
  });

  it("rings the mobile on the staff record with the approved words, in the language chosen", async () => {
    expect(await ring()).toEqual({ state: "calling", id: "call-1" });
    expect(await ring({ language: "hi" })).toEqual({ state: "calling", id: "call-1" });
    expect(rung).toMatchObject([
      { mobileE164: MOBILE, language: "en", script: "Hello Neha, is now a good time?", asks: WORDS.asks },
      { mobileE164: MOBILE, language: "hi", script: "नमस्ते Neha, क्या अभी बात हो सकती है?" },
    ]);
  });

  it("is no call of a client's: it leaves no row, and the provider's news of it moves none", async () => {
    await ring();
    expect(await countOf("calls")).toBe(0);
    const reference = rung[0]?.reference ?? "";
    expect(await newsOfCall(env.DB, "bolna", { id: "call-1", reference }, NOW)).toBe(false);
  });

  it("is in no team's list and in no figure of the week, once it has ended too", async () => {
    await ring();
    now = ended(rung[0]?.reference ?? null);
    expect(await readBack()).toMatchObject({ state: "ended" });
    expect(await reviewedOfAll(NOW)).toEqual({ waiting: 0, reviewed: 0, counted: 0 });
  });

  it("is entered before it rings, so one whose entry fails is never placed", async () => {
    await env.DB.prepare(
      `CREATE TRIGGER no_entry BEFORE INSERT ON audit_log WHEN NEW.action = 'call_words.test'
       BEGIN SELECT RAISE(ABORT, 'made up'); END`,
    ).run();
    await expect(ring()).rejects.toThrow("made up");
    expect(rung).toEqual([]);
    await env.DB.prepare("DROP TRIGGER no_entry").run();
    await ring();
    const row = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'call_words.test'").first("detail");
    expect(row).toBe(JSON.stringify({ step: AT.step, to: NEHA, language: "en" }));
    expect(rung).toHaveLength(1);
  });

  it.each<StopHeard>([{ state: "no", agent: AGENT }, { state: "not_known" }, { state: "key_refused" }])(
    "rings nobody where a wish not to be called may not be heard: $state",
    async (answer) => {
      await write({ ...WORDS, call_kind: "demo_booking" });
      await approve();
      heard = answer;
      expect(await ring()).toEqual({ state: "not_placed" });
      expect([askedOf, rung]).toEqual([["demo_booking"], []]);
      heard = { state: "yes" };
      expect(await ring()).toMatchObject({ state: "calling" });
      expect(rung).toMatchObject([{ kind: "demo_booking" }]);
    },
  );

  it("places nothing while calls are off", async () => {
    expect(await ring({}, { provider: null })).toEqual({ state: "refused", why: "calls_off" });
  });

  it("never says words that wait to be approved, or others than those read", async () => {
    await write({ ...WORDS, script: { ...WORDS.script, en: "Hello {{1}}, a word?" } });
    expect(await ring()).toEqual({ state: "refused", why: "conflict" });
    const { approved } = await callWordings(env.DB, AT);
    expect(await ring({ revision: approved?.revision })).toEqual({ state: "refused", why: "conflict" });
    await approve();
    expect(await ring({ revision: approved?.revision })).toEqual({ state: "refused", why: "conflict" });
    expect(await ring({ step: "second_call" })).toEqual({ state: "refused", why: "conflict" });
    expect(await ring()).toMatchObject({ state: "calling" });
    expect(rung.map(({ script }) => script)).toEqual(["Hello Neha, a word?"]);
  });

  it("goes to nobody without a mobile, to no client, and to no number off the allowlist", async () => {
    expect(await ring({ to: "nobody@maneman.test" })).toEqual({ state: "refused", why: "nobody" });
    expect(await ring({}, { settings: { allowlist: [OTHER] } })).toEqual({ state: "refused", why: "off_allowlist" });
    await aClient(MOBILE);
    expect(await ring()).toEqual({ state: "refused", why: "client" });
    expect(rung).toEqual([]);
    expect(await countOf("calls")).toBe(0);
  });

  it("says whether it was not placed, or whether that is not known", async () => {
    placed = { state: "refused", code: "made_up" };
    expect(await ring()).toEqual({ state: "not_placed" });
    placed = { state: "unknown" };
    expect(await ring()).toEqual({ state: "not_known" });
  });
});

describe("what a test came to", () => {
  it("is read back with the answers that fit what was asked, by their names", async () => {
    await ring();
    expect(await readBack()).toEqual({ state: "calling" });
    now = ended(rung[0]?.reference ?? "");
    expect(await readBack()).toEqual({
      state: "ended",
      result: "done",
      seconds: 108,
      note: "Wants a demo on Saturday.",
      found: [
        { name: "Wants a demo", type: "yes_no", answer: true },
        { name: "Day that suits", type: "day", answer: null },
      ],
      transcript: [{ who: "assistant", said: "Hello Neha, is now a good time?" }],
    });
  });

  it("is still read once other words are approved, by the ones it was placed with", async () => {
    await ring();
    await write({ ...WORDS, asks: [] });
    await approve();
    now = ended(rung[0]?.reference ?? "");
    expect(await readBack()).toMatchObject({ found: [{ name: "Wants a demo" }, { name: "Day that suits" }] });
  });

  it("is still under way where the provider cannot be read just now", async () => {
    now = { state: "unread" };
    expect(await readBack()).toEqual({ state: "calling" });
  });

  it("tells nothing of a call that is no test of this step's", async () => {
    await ring();
    now = ended(rung[0]?.reference ?? "");
    expect(await readBack({ ...AT, step: "second_call" })).toBeNull();
    for (const reference of [null, "a-clients-call.1", `test.${crypto.randomUUID()}.${crypto.randomUUID()}`]) {
      now = ended(reference);
      expect(await readBack()).toBeNull();
    }
  });

  it("is never asked for of a client's call", async () => {
    await ring();
    now = ended(rung[0]?.reference ?? "");
    await aClient(OTHER);
    await env.DB.prepare(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
         provider_call_id, placed_at, created_at)
       VALUES ('theirs', 'p-client', 'credits', 'first', 1, 'placed', 1, 2, ?1, 'bolna', 'call-1', ?1, ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    expect(await readBack()).toBeNull();
    expect(reads).toBe(0);
  });
});

it("a member of staff is called by the first name of their e-mail", () => {
  expect(["priya.sharma@maneman.test", "ravi@maneman.test", "neha_k@maneman.test"].map(staffFirstName)).toEqual([
    "Priya",
    "Ravi",
    "Neha",
  ]);
});
