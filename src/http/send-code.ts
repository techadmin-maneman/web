// Sends a one-time code after the response has gone (docs/decisions/0030-one-time-codes.md),
// so a real send takes no longer to answer than a challenge that sends nothing. The answer
// is the same either way, so a code that is not sent says why in the log, and only there.
//
// A code that does not go leaves nobody able to sign in. One WhatsApp fails to send goes again by SMS, the same
// code, wherever SMS is on; one that goes neither way counts as failed. Failures are counted by the hour, and the
// third in an hour tells ops; the next code that does go closes the alert
// (docs/decisions/0067-alerts-and-silent-failures.md).
//
// Every code asked for, a first one or one sent again, counts against its number's day and its address's hour (a
// day, for the site's forms), whoever holds the number. Only a code that is sent counts against the day's ceiling, so
// a number nobody here knows costs nothing more and is answered like any other. The client app, the technician app and the site's
// forms each have a ceiling of their own, so none of them can stop another's codes.
//
// A code is always asked for by the phone that receives it, so staging's messaging allowlist never holds one back
// (docs/decisions/0025-phase-2-conflicts-register.md, item 84; ADR 0097) — unless the account is a test record one
// of our own scripts made, marked on the person (people.test_record), which is messaged only on the allowlist like
// any other (src/policy/staging-test-records.ts). Production's allowlist is empty, and production marks no test
// record, so neither changes anything there.
//
// A code that reached WhatsApp leaves a line in the client's chat that one went, never the code
// (docs/decisions/0388-every-message-in-the-chat.md). A technician's leaves none.

import type { Context } from "hono";
import type { AppEnv } from "./context.ts";
import type { LoginSettings } from "../config/settings.ts";
import { keepLoginCode } from "../domain/care/automatic-messages.ts";
import { alertCeilingReached, ceilingReached, withinCeiling, type Ceiling } from "../domain/platform/ceilings.ts";
import { countOne, takeOne, type CountedAt } from "../domain/sign-in/rate-limit.ts";
import { scrubString } from "../log.ts";
import { isMessageHeldBack, skipsAddressLimits } from "../policy/staging-test-records.ts";
import type { CodeChannel } from "../providers/codes.ts";
import { afterResponse } from "./after-response.ts";
import { ALERT_WORDS } from "../config/alert-words.ts";

/** Failed sends in one hour before ops are told: one is a mistyped number, three is the bridge. */
const FAILURES_PER_HOUR_TO_ALERT = 3;

/** Where a code is asked for: the client app's login, the technician app's, or a form on the site. */
type CodeSurface = "login" | "tech" | "form";

/** How a request for a code is answered: open, or refused because the address, the number or the day is spent. */
export type CodeGate = "open" | "address_spent" | "number_spent" | "busy";

/** The day's ceiling a code counts against: each surface has its own. */
type CodeCeiling = Extract<Ceiling, "login_code" | "tech_code" | "form_code">;

const CEILING_OF: Readonly<Record<CodeSurface, CodeCeiling>> = {
  login: "login_code",
  tech: "tech_code",
  form: "form_code",
};

const countedAt = (c: Context<AppEnv>, now: Date): CountedAt => ({ now, settings: c.var.config.settings });

/** Whether today's ceiling is reached already; the first refusal of the day tells ops. Counts nothing. */
async function ceilingSpent(c: Context<AppEnv>, ceiling: CodeCeiling, now: Date): Promise<boolean> {
  if (!(await ceilingReached(c.env.DB, ceiling, countedAt(c, now)))) return false;
  await alertCeilingReached(c.env.DB, c.var.deps.alert, ceiling, countedAt(c, now));
  return true;
}

/**
 * Whether one more code may be asked for this number: the surface's ceiling, then the address's codes (this hour for a
 * login, today for the site's forms) and the number's today, each counted under the surface's own scope. The answer is
 * the same whoever holds the number, except a staging test record, which skips the address's limit.
 */
export async function mayAskForCode(
  c: Context<AppEnv>,
  input: {
    readonly surface: CodeSurface;
    /** The number as the limits key it (mobileHashOf). */
    readonly mobileHash: string;
    readonly ipHash: string;
    readonly now: Date;
    /** Whether the number is a test record's (src/domain/platform/test-records.ts). */
    readonly testRecord: boolean;
  },
): Promise<CodeGate> {
  if (await ceilingSpent(c, CEILING_OF[input.surface], input.now)) return "busy";
  const db = c.env.DB;
  const at = countedAt(c, input.now);
  const withinAddress =
    skipsAddressLimits(c.var.config.environment, input.testRecord) ||
    (await takeOne(db, `${input.surface}:code:ip`, input.ipHash, at));
  if (!withinAddress) return "address_spent";
  const withinNumber = await takeOne(db, `${input.surface}:code:mobile`, input.mobileHash, at);
  return withinNumber ? "open" : "number_spent";
}

/**
 * The code a new challenge is made with when it is not a random one: staging's known code for one of our own test
 * records, or locally the fixed code for everyone. Null means a fresh random code.
 */
export function knownCode({ login, testRecord }: { login: LoginSettings; testRecord: boolean }): string | null {
  if (login.testRecordCode !== null && testRecord) return login.testRecordCode;
  return login.fixedCode;
}

/** A number change's two codes: the known code proves only the number a test record already has, never the new one. */
export function numberChangeCodes(
  login: LoginSettings,
  testRecord: boolean,
): { old: string | null; new: string | null } {
  return { old: knownCode({ login, testRecord }), new: knownCode({ login, testRecord: false }) };
}

/**
 * Whether this account's code would be held back by staging's allowlist: only ever true for one of our own
 * scripts' test records. A code is never automatic, so a real account's is never held back by it.
 */
function codeHeldBack(c: Context<AppEnv>, sendsTo: string, testRecord: boolean): boolean {
  return isMessageHeldBack(c.var.config.settings.messaging, { automatic: false, testRecord, mobileE164: sendsTo });
}

/**
 * Nothing is sent when no account here holds the number, and the caller passes none; nor to a test record one of
 * our own scripts made, off the allowlist; nor once the surface's ceiling is reached. Each is logged as
 * `login_code_not_sent` with its reason. Neither the code nor the number is ever logged.
 *
 * A code that will be sent is counted against its surface's ceiling here, after the response, so the answer to a
 * number someone holds waits on no more than the answer to one nobody does. `surface` is null where the caller
 * counted it already.
 */
export async function sendCodeAfterResponse({
  c,
  surface,
  mobileE164,
  testRecord,
  channel,
  code,
}: {
  c: Context<AppEnv>;
  surface: CodeSurface | null;
  mobileE164: string | null;
  testRecord: boolean;
  channel: CodeChannel;
  code: string;
}): Promise<void> {
  const { log, deps } = c.var;
  const work = (async () => {
    if (mobileE164 === null) {
      log.info("login_code_not_sent", { channel, reason: "no account holds the number" });
      return;
    }
    if (codeHeldBack(c, mobileE164, testRecord)) {
      log.info("login_code_not_sent", { channel, reason: "number not on the allowlist" });
      return;
    }
    if (surface !== null && !(await withinCodeCeiling(c, deps.now(), CEILING_OF[surface]))) {
      log.info("login_code_not_sent", { channel, reason: "the day's codes are spent" });
      return;
    }
    const inChat = surface !== "tech";
    const failed = await sendOne(c, { channel, to: mobileE164, code, inChat });
    if (failed === null) return;
    // A number not on WhatsApp, or the bridge down: the same code goes by SMS, where there is SMS.
    if (channel === "whatsapp" && deps.codes.smsAvailable) {
      if ((await sendOne(c, { channel: "sms", to: mobileE164, code, fallback: true })) === null) return;
    }
    await countFailure(c, failed);
  })().catch((error: unknown) => {
    log.error("login_code_error", { channel, error });
  });
  await afterResponse(c, work);
}

/** Sends the code one way: null once it has gone, else what the provider said, as it is logged. */
async function sendOne(
  c: Context<AppEnv>,
  {
    channel,
    to,
    code,
    inChat = false,
    fallback = false,
  }: { channel: CodeChannel; to: string; code: string; inChat?: boolean; fallback?: boolean },
): Promise<string | null> {
  const { log, deps } = c.var;
  const result = await deps.codes.send(channel, to, code);
  if (result.ok) {
    log.info("login_code_sent", fallback ? { channel, fallback } : { channel });
    await deps.resolveAlert("login_codes_failing");
    if (inChat && channel === "whatsapp") {
      const { providerMessageId } = result;
      await keepLoginCode(c.env.DB, { mobileE164: to, providerMessageId, at: deps.now() });
    }
    return null;
  }
  const detail = scrubString(result.detail).slice(0, 200);
  log.warn("login_code_failed", { channel, detail });
  return detail;
}

async function countFailure(c: Context<AppEnv>, detail: string): Promise<void> {
  const failed = await countOne(c.env.DB, "login_code_failed", "all", c.var.deps.now());
  if (failed < FAILURES_PER_HOUR_TO_ALERT) return;
  await c.var.deps.alertOnce({
    key: "login_codes_failing",
    message: ALERT_WORDS.login_codes_failing({ failed, detail }),
  });
}

/** One more code today, counted across every number; false, with one alert a day, once the ceiling is reached. */
export async function withinCodeCeiling(
  c: Context<AppEnv>,
  now: Date,
  ceiling: CodeCeiling = "login_code",
): Promise<boolean> {
  return withinCeiling(c.env.DB, c.var.deps.alert, ceiling, countedAt(c, now));
}
