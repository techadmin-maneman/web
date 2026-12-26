// A call's words tried on one of the team (docs/decisions/0441-calls-in-the-flows.md): the approved ones, rung on the
// mobile of their staff record alone. It is no call of a client's: it has no row, so it is in no record, no Timeline and
// no limit, and what came of it is read from the provider while its drawer is open and never stored. The provider's name
// for it alone is kept a day, in the answer a repeated request is given (src/http/idempotency.ts).

import { mayCallNumber, type CallingSettings } from "../../config/calling-settings.ts";
import { createCallBudget } from "../../lib/call-budget.ts";
import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import type { Logger } from "../../log.ts";
import { toldOfThem } from "../../policy/call-told.ts";
import { scriptFor } from "../../policy/call-words.ts";
import { answersOf, keptNote, type Answer, type CallResult } from "../../policy/calls.ts";
import type { Ask } from "../../policy/flow-asks.ts";
import { CallWords } from "../../policy/flows.ts";
import { MADE_UP } from "../../policy/made-up-person.ts";
import type { CallingProvider, Turn } from "../../providers/calling/index.ts";
import { callStanding } from "../flows/call-standing.ts";
import type { CallAt } from "../flows/call-wordings.ts";
import { kindsNow } from "../flows/kinds-now.ts";
import { testMobileOf } from "../ops/staff-mobiles.ts";
import { opsEntry, recordAudit, type Written } from "../platform/audit.ts";
import { versionInUse } from "./call-agents.ts";
import { kindsHeard } from "./hearing-stops.ts";

interface Context {
  readonly db: D1Database;
  /** Who places the calls; null while calls are off. */
  readonly provider: CallingProvider | null;
  readonly settings: Pick<CallingSettings, "allowlist"> | null;
  readonly log: Logger;
}

type NotRung = "calls_off" | "conflict" | "nobody" | "client" | "off_allowlist";
export type TestCall =
  | { readonly state: "calling"; readonly id: string }
  /** `not_known` where no answer came: they may be ringing, so it is not placed again. */
  | { readonly state: "not_placed" | "not_known" }
  | { readonly state: "refused"; readonly why: NotRung };

/** Ours for a test: no try of a client's call reads like it, and it names the words that were tried. */
const referenceFor = (revision: string): string => `test.${revision}.${crypto.randomUUID()}`;
const REFERENCE = /^test\.([0-9a-f-]{36})\.[0-9a-f-]{36}$/;

/** "priya.sharma@maneman.in" is "Priya": the list of staff has their e-mail alone. */
export function staffFirstName(email: string): string {
  const [name = ""] = (email.split("@")[0] ?? "").split(/[._-]+/).filter((part) => part !== "");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const refused = (why: NotRung): TestCall => ({ state: "refused", why });

/** Rings the member of staff, by their record's mobile alone, with the approved words as `revision` names the ones read. */
export async function placeTestCall(
  { db, provider, settings, log }: Context,
  test: CallAt & { readonly to: string; readonly language: "en" | "hi"; readonly revision: string },
  written: Written,
): Promise<TestCall> {
  if (provider === null) return refused("calls_off");
  const found = await testMobileOf(db, test.to);
  if (typeof found === "string") return refused(found);
  if (!mayCallNumber(settings, found.mobileE164)) return refused("off_allowlist");
  const { going, next } = await callStanding(db, test);
  // While new words wait for a yes, a test would go in the old ones.
  const ready = next?.isDraft === true ? null : (next ?? going);
  if (ready?.revision !== test.revision) return refused("conflict");
  const { script, asks, call_kind: kind = null } = ready.words;
  const firstName = staffFirstName(test.to);
  const said = scriptFor(script[test.language], firstName);
  // Words are approved in both languages at once, so one with none was never approved.
  if (said.trim() === "") return refused("conflict");
  // As a client's: none is placed that a wish not to be called would not be heard on.
  if (kind !== null) {
    const heard = await kindsHeard({ db, provider, budget: createCallBudget(1), now: written.now, log }, [kind]);
    if (heard.kinds.length === 0) return { state: "not_placed" };
  }
  // Entered before it rings: a call placed whose entry then failed would be answered as one that never was.
  const { flow, step, to, language } = test;
  const entry = opsEntry(written, "call_words.test", { kind: "call_words", id: flow }, { step, to, language });
  await recordAudit(db, entry, written.now);
  const version = kind === null ? null : await versionInUse(db, provider.name, kind);
  // Told of nobody real: only the name is theirs whom it rings.
  const theirs = { ...MADE_UP, first_name: firstName, full_name: firstName };
  const placed = await provider.place({
    reference: referenceFor(test.revision),
    kind,
    firstName,
    mobileE164: found.mobileE164,
    language,
    script: said,
    asks: version?.finds ?? asks,
    about: version === null ? "" : toldOfThem(version.told, theirs),
  });
  if (placed.state === "placed") return { state: "calling", id: placed.id };
  log.warn("test_call_failed", placed);
  return { state: placed.state === "unknown" ? "not_known" : "not_placed" };
}

/** An answer as the Timeline tells a client's; null where it was not found out. */
interface Found extends Pick<Ask, "name" | "type"> {
  readonly answer: Answer | null;
}
export interface EndedTest {
  readonly state: "ended";
  readonly result: CallResult;
  readonly seconds: number;
  readonly note: string | null;
  readonly found: readonly Found[];
  readonly transcript: readonly Turn[];
}

/** The words a test of this step was placed with, by its reference; null where it is no test of this step's. */
async function wordsTried(db: D1Database, { flow, step }: CallAt, reference: string | null): Promise<CallWords | null> {
  const [, revision] = REFERENCE.exec(reference ?? "") ?? [];
  if (revision === undefined) return null;
  const row = await db
    .prepare(
      `SELECT words FROM call_wordings WHERE flow_id = ?1 AND step = ?2 AND revision = ?3 AND approved_at IS NOT NULL`,
    )
    .bind(flow, step, revision)
    .first<Pick<Rows["call_wordings"], "words">>();
  return row === null ? null : storedJson(CallWords, row.words, "call_wordings.words");
}

/** What a call of these words finds out: its kind's answers, as its agent carries them, or its own where it has none. */
async function findsOf(db: D1Database, { name }: CallingProvider, words: CallWords): Promise<readonly Ask[]> {
  const { call_kind: kind, asks } = words;
  if (kind === undefined) return asks;
  return (await versionInUse(db, name, kind))?.finds ?? (await kindsNow(db)).get(kind) ?? asks;
}

/** What a test has come to by now; null for a call that is no test of this step's, so that no client's is ever told. */
export async function readTestCall(
  { db, provider }: { readonly db: D1Database; readonly provider: CallingProvider },
  { call, ...at }: CallAt & { readonly call: string },
): Promise<EndedTest | { readonly state: "calling" } | null> {
  const isClients = await db.prepare("SELECT 1 FROM calls WHERE provider_call_id = ?1").bind(call).first();
  if (isClients !== null) return null;
  const now = await provider.read(call, null);
  // One that cannot be read just now may be read the next time.
  if (now.state !== "ended") return { state: "calling" };
  const words = await wordsTried(db, at, now.reference);
  if (words === null) return null;
  const { result, seconds, transcript } = now;
  const asks = await findsOf(db, provider, words);
  const answers = answersOf(asks, now.answers);
  return {
    state: "ended",
    result,
    seconds,
    note: keptNote(now.note),
    found: asks.map(({ key, name, type }) => ({ name, type, answer: answers[key] ?? null })),
    transcript,
  };
}
