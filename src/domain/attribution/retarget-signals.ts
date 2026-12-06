// Retargeting signals (docs/decisions/0362-tryon-look-shared.md): what a visitor did that marks them for our
// retargeting audiences and is never a lead or a conversion. The only lead actions for marketing are a booking and a
// call (ADR 0288); a try-on is not one. The one signal is a try-on look shared: WhatsApp's first receipt for the
// message carrying the look, delivered or read, records it, once a try-on, in the same batch as the receipt. Nothing
// fires on the claim, the render or a look that never reached the phone.
//
// It is told to Meta, as the custom event TryOnLookShared on the Pixel's dataset, and to GA4, as tryon_look_shared on
// the visitor GA4's cookie named at the claim. None is sent of a test record, a person erased or who asked that nothing
// of theirs go to Google or Meta, a claim under a gate notice that did not tell of it (gate-v8 is the first), or a
// visitor who declined the cookie bar at the claim; GA4 is not sent one with no GA4 visitor. Each platform's sends wait, are tried again and given up as the conversions' do (./conversion-sends.ts),
// apart from them, so a signal never holds up a conversion.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import { AD_SHARING_GATE_NOTICES } from "../../config/notices.ts";
import { metaPhoneHash } from "../../lib/ad-match.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { DAY_MS, MINUTE_MS } from "../../lib/durations.ts";
import { sha256Hex } from "../../lib/hash.ts";
import type { Logger } from "../../log.ts";
import type { SendOutcome } from "../../providers/conversions/index.ts";
import type { SignalPlatform, SignalPlatforms, SignalToSend } from "../../providers/retarget/index.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";

type Platform = keyof SignalPlatforms;

/**
 * How long after it each platform still takes a signal: Meta's website events a week; GA4's Measurement Protocol
 * three days, a margin inside the 72 hours it backdates an event by.
 */
const TAKEN_FOR_MS: Readonly<Record<Platform, number>> = { meta: 7 * DAY_MS, ga4: 3 * DAY_MS - 60 * MINUTE_MS };

/** How long each try after a failure waits, in minutes: the last given up after. */
const WAITS_MINUTES = [1, 5, 30, 120, 720] as const;

/** How long a platform that refuses our account is left before its signals are tried again. */
const HELD_MINUTES = 60;

/** How many of each platform's sends one run makes at most. */
const PER_RUN = 25;

const PLATFORM_NAMES: Readonly<Record<Platform, string>> = { meta: "Meta", ga4: "GA4" };

/** The gate notices that tell of the look shared, as a SQL list. */
const TELLS_OF_ADS = AD_SHARING_GATE_NOTICES.map((version) => `'${version}'`).join(", ");

/**
 * Why a person's signal is never sent, as SQL over people `p`, their attribution `pa`, the try-on's first look `r` and
 * the claim's touch `t`: a test record, one who asked us to stop, a claim under a gate notice that did not tell of it,
 * or a visitor who declined the cookie bar, at the claim (kept on the job) or later (kept on the touch); null where it
 * may be.
 */
const NEVER = `CASE WHEN p.test_record = 1 THEN 'test_record' WHEN p.erased_at IS NOT NULL THEN 'erased'
  WHEN pa.sharing_stopped_at IS NOT NULL THEN 'sharing_stopped'
  WHEN r.gate_notice IS NULL OR r.gate_notice NOT IN (${TELLS_OF_ADS}) THEN 'notice_without_ads'
  WHEN r.ad_consent = 'denied' OR t.ad_consent = 'denied' THEN 'ad_consent_denied'
  END`;

/** The try-on's first look `r` of the job `j` a message carries, its lead and the claim's touch. */
const CLAIM = `JOIN tryon_jobs r ON r.id = COALESCE(j.parent_job_id, j.id)
    LEFT JOIN leads l ON l.id = r.lead_id
    LEFT JOIN touches t ON t.id = l.touch_id`;

/**
 * The statement that records a try-on's look as shared, for WhatsApp's receipt of the message `?1` carrying it, at
 * `?2`; to go in the batch that records the receipt. A try-on's second receipt, or a second look's, adds nothing.
 */
export function lookSharedStatement(db: D1Database, providerMessageId: string, at: string): D1PreparedStatement {
  return db
    .prepare(
      `WITH shared AS (
         SELECT r.id AS subject_id, m.person_id, r.ga_client_id, ${NEVER} AS never
         FROM outbound_messages m JOIN tryon_jobs j ON j.id = m.subject_id ${CLAIM}
           JOIN people p ON p.id = m.person_id LEFT JOIN person_attribution pa ON pa.person_id = m.person_id
         WHERE m.provider_message_id = ?1 AND m.kind = 'tryon_result'
       )
       INSERT INTO retarget_signals (event_id, signal, subject_id, person_id, occurred_at, meta_state, meta_error,
         meta_next_at, ga4_state, ga4_error, ga4_next_at, created_at)
       SELECT 'tryon_look_shared.' || subject_id, 'tryon_look_shared', subject_id, person_id, ?2,
         iif(never IS NULL, 'pending', 'skipped'), never, iif(never IS NULL, ?2, NULL),
         iif(COALESCE(never, iif(ga_client_id IS NULL, 'no_ga_visitor', NULL)) IS NULL, 'pending', 'skipped'),
         COALESCE(never, iif(ga_client_id IS NULL, 'no_ga_visitor', NULL)),
         iif(COALESCE(never, iif(ga_client_id IS NULL, 'no_ga_visitor', NULL)) IS NULL, ?2, NULL), ?2
       FROM shared WHERE true
       ON CONFLICT DO NOTHING`,
    )
    .bind(providerMessageId, at);
}

/** Each of a person's waiting signals let go, as they ask that nothing more go to Google or Meta. */
export function signalsLetGoStatements(db: D1Database, personId: string): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `UPDATE retarget_signals SET meta_state = 'skipped', meta_error = 'sharing_stopped', meta_next_at = NULL
         WHERE person_id = ?1 AND meta_state = 'pending'`,
      )
      .bind(personId),
    db
      .prepare(
        `UPDATE retarget_signals SET ga4_state = 'skipped', ga4_error = 'sharing_stopped', ga4_next_at = NULL
         WHERE person_id = ?1 AND ga4_state = 'pending'`,
      )
      .bind(personId),
  ];
}

interface Due {
  readonly event_id: string;
  readonly signal: SignalToSend["signal"];
  readonly person_id: string;
  readonly occurred_at: string;
  readonly tries: number;
  readonly mobile_e164: string;
  readonly never: string | null;
  readonly ga_client_id: string | null;
  readonly ga_session_id: string | null;
  readonly fbc: string | null;
  readonly fbp: string | null;
  readonly client_ip: string | null;
  readonly user_agent: string | null;
}

/** Each platform's sends falling due, the oldest first, with what they are built from. */
const DUE_META = `SELECT s.event_id, s.signal, s.person_id, s.occurred_at,
    s.meta_tries AS tries, p.mobile_e164, ${NEVER} AS never, r.ga_client_id, r.ga_session_id,
    t.fbc, t.fbp, t.client_ip, t.user_agent
  FROM retarget_signals s JOIN people p ON p.id = s.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = s.person_id
    JOIN tryon_jobs j ON j.id = s.subject_id ${CLAIM}
  WHERE s.meta_state = 'pending' AND s.meta_next_at <= ?1
  ORDER BY s.meta_next_at LIMIT ?2`;
const DUE_GA4 = `SELECT s.event_id, s.signal, s.person_id, s.occurred_at,
    s.ga4_tries AS tries, p.mobile_e164, ${NEVER} AS never, r.ga_client_id, r.ga_session_id,
    t.fbc, t.fbp, t.client_ip, t.user_agent
  FROM retarget_signals s JOIN people p ON p.id = s.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = s.person_id
    JOIN tryon_jobs j ON j.id = s.subject_id ${CLAIM}
  WHERE s.ga4_state = 'pending' AND s.ga4_next_at <= ?1
  ORDER BY s.ga4_next_at LIMIT ?2`;

/** A send's outcome on its platform's columns, while it is still waiting. */
const WRITE_META = `UPDATE retarget_signals SET meta_state = ?2, meta_tries = meta_tries + ?3, meta_error = ?4,
    meta_next_at = ?5, meta_sent_at = ?6
  WHERE event_id = ?1 AND meta_state = 'pending'`;
const WRITE_GA4 = `UPDATE retarget_signals SET ga4_state = ?2, ga4_tries = ga4_tries + ?3, ga4_error = ?4,
    ga4_next_at = ?5, ga4_sent_at = ?6
  WHERE event_id = ?1 AND ga4_state = 'pending'`;

/** Every signal of a platform due by ?2, put off until ?1: the platform refuses our account. */
const HOLD_META = "UPDATE retarget_signals SET meta_next_at = ?1 WHERE meta_state = 'pending' AND meta_next_at <= ?2";
const HOLD_GA4 = "UPDATE retarget_signals SET ga4_next_at = ?1 WHERE ga4_state = 'pending' AND ga4_next_at <= ?2";

/** What a run needs: its time, its budget of outside calls, its log, ops' alerts, and the site's address. */
export interface SignalRun {
  readonly now: Date;
  readonly budget: CallBudget;
  readonly log: Logger;
  readonly alerts: { readonly alertOnce: AlertOnce; readonly resolveAlert: ResolveAlert };
  /** The site's own address, which a website event is told it began on. */
  readonly origin: string;
}

/** Why a waiting signal is not for the platform after all, or null where it is: checked again as it is sent. */
function notFor(platform: Platform, due: Due, now: Date): string | null {
  if (due.never !== null) return due.never;
  if (platform === "ga4" && due.ga_client_id === null) return "no_ga_visitor";
  return now.getTime() - Date.parse(due.occurred_at) > TAKEN_FOR_MS[platform] ? "too_old" : null;
}

async function toSend(due: Due, run: SignalRun): Promise<SignalToSend> {
  const [phone, externalId] = await Promise.all([metaPhoneHash(due.mobile_e164), sha256Hex(due.person_id)]);
  return {
    eventId: due.event_id,
    signal: due.signal,
    occurredAt: new Date(due.occurred_at),
    sourceUrl: `${run.origin}/try`,
    phone,
    externalId,
    browser: { fbc: due.fbc, fbp: due.fbp, ip: due.client_ip, userAgent: due.user_agent },
    ga: due.ga_client_id === null ? null : { clientId: due.ga_client_id, sessionId: due.ga_session_id },
  };
}

/** The row as an outcome leaves it: sent; waiting again, a longer wait each try; or given up. */
function written(
  db: D1Database,
  send: { readonly platform: Platform; readonly due: Due; readonly now: Date },
  outcome: SendOutcome | { readonly kind: "skipped"; readonly why: string },
): D1PreparedStatement {
  const { platform, due, now } = send;
  const tried = outcome.kind === "skipped" || outcome.kind === "held" ? 0 : 1;
  const set = (state: string, error: string | null, next: string | null, sentAt: string | null) =>
    (platform === "meta" ? db.prepare(WRITE_META) : db.prepare(WRITE_GA4)).bind(
      due.event_id,
      state,
      tried,
      error,
      next,
      sentAt,
    );
  if (outcome.kind === "skipped") return set("skipped", outcome.why, null, null);
  if (outcome.kind === "sent") return set("sent", null, null, now.toISOString());
  if (outcome.kind === "held") {
    return set("pending", outcome.error, new Date(now.getTime() + HELD_MINUTES * MINUTE_MS).toISOString(), null);
  }
  const wait = WAITS_MINUTES[due.tries];
  if (outcome.kind === "refused" || wait === undefined) return set("failed", outcome.error, null, null);
  return set("pending", outcome.error, new Date(now.getTime() + wait * MINUTE_MS).toISOString(), null);
}

async function sendFor(
  db: D1Database,
  platform: Platform,
  sender: SignalPlatform,
  run: SignalRun,
): Promise<Record<string, number>> {
  const dueNow = platform === "meta" ? db.prepare(DUE_META) : db.prepare(DUE_GA4);
  const { results } = await dueNow.bind(run.now.toISOString(), PER_RUN).all<Due>();
  const counted: Record<string, number> = {};
  for (const due of results) {
    const why = notFor(platform, due, run.now);
    let outcome: SendOutcome | { readonly kind: "skipped"; readonly why: string };
    if (why !== null) outcome = { kind: "skipped", why };
    else {
      if (!run.budget.spend(1)) break;
      outcome = await sender.send(await toSend(due, run));
    }
    await written(db, { platform, due, now: run.now }, outcome).run();
    counted[outcome.kind] = (counted[outcome.kind] ?? 0) + 1;
    if (outcome.kind === "refused")
      run.log.warn("signal_refused", { platform, signal: due.signal, error: outcome.error });
    if (outcome.kind === "held") {
      // Every send would be refused the same way: the rest wait with it, and ops are told once.
      const until = new Date(run.now.getTime() + HELD_MINUTES * MINUTE_MS).toISOString();
      await (platform === "meta" ? db.prepare(HOLD_META) : db.prepare(HOLD_GA4))
        .bind(until, run.now.toISOString())
        .run();
      run.log.warn("signals_held", { platform, error: outcome.error });
      await run.alerts.alertOnce({
        key: `signals_held:${platform}`,
        message: ALERT_WORDS.signals_held({ platform: PLATFORM_NAMES[platform], error: outcome.error }),
      });
      break;
    }
  }
  if ((counted.sent ?? 0) > 0) await run.alerts.resolveAlert(`signals_held:${platform}`);
  return counted;
}

/** One run's sends, to each platform that is on; a platform that is off keeps its signals waiting. */
export async function sendSignals(db: D1Database, platforms: SignalPlatforms, run: SignalRun): Promise<void> {
  for (const platform of ["meta", "ga4"] as const) {
    const sender = platforms[platform];
    if (sender === null) continue;
    const counted = await sendFor(db, platform, sender, run);
    if (Object.keys(counted).length > 0) run.log.info("signals_sent", { platform, ...counted });
  }
}
