// Reading and writing the business inputs ops set for themselves
// (migrations/0033_ops_settings.sql, docs/decisions/0061-ops-editable-inputs.md).
//
// ops_settings keeps a row per input, as the record of who set what and when.
// What the request path reads is one row beside it, ops_settings_snapshot,
// which migration 0054's triggers rewrite from those rows in the same
// transaction as every change to them. It is read once per isolate and held
// for SETTINGS_TTL_MS, so a change reaches every request within that window
// without a deploy, and at once on the isolate that made it, and a read costs one row however long the register grows
// (docs/decisions/0088-every-policy-in-the-console.md, ADR 0009).
//
// A row that is not there, and a store that cannot be read at all, both mean
// the committed default. The system runs on the numbers in the code until
// somebody sets one, and it never runs on a nought.

import type { RefusedMessages } from "../../policy/message-refusals.ts";
import type { Ratings } from "../../policy/ratings.ts";
import type { DriveEstimate } from "../../policy/drive-estimate.ts";
import type { Allotment } from "../../policy/allotment.ts";
import type { Steering } from "../../policy/steering.ts";
import type { DriveLearning, DriveTimes } from "../../policy/learned-drives.ts";
import type { BookingRules, WorkingHours } from "../../policy/start-times.ts";
import type { VisitType } from "../../config/visit-types.ts";
import type { CareHours } from "../../policy/care-hours.ts";
import type { LeadRules } from "../../policy/leads.ts";
import type { AdLimits } from "../../policy/ad-limits.ts";
import type { RemedyLimit } from "../../policy/remedies.ts";
import {
  checkValue,
  OPS_SETTINGS,
  settingNamed,
  type OpsSetting,
  type OpsSettingName,
  type OpsValues,
  type SettingValue,
} from "../../policy/ops-settings.ts";
import type { PaymentHold } from "../../config/scheduling.ts";
import type { NextVisitDays } from "../../policy/next-visit.ts";
import type { Charges } from "../../policy/moving-a-visit.ts";
import type { Waiver, Waits } from "../../policy/no-show.ts";
import type { PhoneClock } from "../../policy/phone-clock.ts";
import type { ReferralReward } from "../../policy/referral-reward.ts";
import type { Slas } from "../../policy/tasks.ts";
import type { TechnicianWorkFigures } from "../../policy/technician-work.ts";
import type { CreditReminderDays } from "../../policy/credit-reminders.ts";
import type { CycleCounts } from "../../policy/cycle-counts.ts";
import type { ForecastAssumptions } from "../../policy/forecast.ts";
import type { KitCheck } from "../../policy/kit-check.ts";
import type { PaymentLinks } from "../../policy/pay-by-link.ts";
import type { StockWatch } from "../../policy/stock.ts";
import type { StockQuality } from "../../policy/stock-quality.ts";
import type { StockUsage } from "../../policy/stock-usage.ts";
import { auditStatement, type AuditActor } from "./audit.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import type { CallTimes } from "../../policy/calls.ts";
import type { PromotionTimes } from "../../policy/promotion-times.ts";
import type { CheckInDays } from "../../policy/follow-ups.ts";
import type { PatchRule } from "../../policy/current-patch.ts";
import type { PersonLimits } from "../../policy/person-limits.ts";

/** How long an isolate holds the store before reading it again. The staleness window. */
export const SETTINGS_TTL_MS = MINUTE_MS;

/** Every ops-set input, resolved: what the store holds, or the committed default. */
export interface OpsInputs {
  /** Booking by start time (docs/decisions/0210-booking-by-start-time.md). */
  readonly bookingRules: BookingRules;
  readonly sameDayBooking: Readonly<Record<VisitType, string>>;
  readonly workingHours: WorkingHours;
  readonly driveEstimate: DriveEstimate;
  /** Straight-line km from home a technician takes visits within, unless their own is set (src/policy/reach.ts). */
  readonly technicianRadiusKm: number;
  /** How long a consultation and fit in one visit is booked for (src/policy/one-visit.ts). */
  readonly oneVisitMinutes: number;
  /** The overflow ring and what each of a choice's costs counts as (src/policy/allotment.ts). */
  readonly allotment: Allotment;
  /** How many of a day's times clients see marked Recommended, and the most driving a time shown to them adds. */
  readonly steering: Steering;
  /** Whether learned drive times are used, and how many drives an hour needs and how far back they are learned from. */
  readonly driveTimes: DriveTimes;
  readonly driveLearning: DriveLearning;
  readonly checkinRadiusM: number;
  /** The check-in radius at a pin Google placed only roughly (src/policy/check-in.ts). */
  readonly checkinRadiusApproximateM: number;
  readonly noShowWaitMin: Waits;
  readonly phoneClock: PhoneClock;
  readonly changeNoticeHours: number;
  readonly lateChangeCharges: Charges;
  readonly noShowCharges: Charges;
  readonly noShowWaiver: Waiver;
  /** Days a client may dispute a no-show's charge after it (src/policy/no-show.ts). */
  readonly disputeWindowDays: number;
  readonly addressUnlockHour: number;
  readonly reminderHour: number;
  readonly taskSlaHours: Slas;
  readonly nextVisitDays: NextVisitDays;
  readonly paymentHold: PaymentHold;
  readonly technicianWork: TechnicianWorkFigures;
  /** When Care are on and how soon they reply (src/policy/care-hours.ts). */
  readonly careHours: CareHours;
  readonly leadRules: LeadRules;
  /** When the Marketing page marks a campaign or an ad as held back (src/policy/ad-limits.ts). */
  readonly adLimits: AdLimits;
  /** "on" where new people on WhatsApp get the menu (src/policy/whatsapp-menu.ts). */
  readonly whatsappMenu: string;
  /** Free visits Care give without approval (src/policy/remedies.ts). */
  readonly remedyLimit: RemedyLimit;
  /** Days lapsed before the retention figures count a client lost (src/policy/client-standing.ts). */
  readonly lostAfterDays: number;
  readonly taskLapseDays: number;
  /** A rupee order worth more than this needs a second approver (src/policy/purchasing.ts). */
  readonly poSecondApprovalAboveRupees: number;
  /** Rupees to one unit of each other currency, for approvals (src/policy/purchasing.ts). */
  readonly poRupeesToOne: Readonly<Record<string, number>>;
  /** "second" where an order its drafter approves needs another manager too (src/policy/purchasing.ts). */
  readonly poOwnApproval: string;
  /** Days past its promised date before a custom order is late (src/policy/purchasing.ts). */
  readonly customOrderGraceDays: number;
  /** The forecast's period and horizon (src/policy/forecast.ts). */
  readonly planningPeriodDays: number;
  readonly planningHorizonPeriods: number;
  readonly referralReward: ReferralReward;
  /** How long a payment link holds, closes and takes payment (src/policy/pay-by-link.ts). */
  readonly paymentLinks: PaymentLinks;
  /** Minutes after arriving the client may still be told (src/policy/check-in.ts). */
  readonly arrivalNoticeMin: number;
  /** How long before setting off a technician is told to leave, and when the next day's jobs are sent (ADR 0250). */
  readonly leaveNoticeMin: number;
  readonly dayAheadHour: number;
  /** Hours of a technician's working day leave must cover to be half a day in Frappe HR (src/policy/ops-settings-hr.ts). */
  readonly halfDayLeaveHours: number;
  /** When a kind of WhatsApp refused too often tells Care (src/policy/message-refusals.ts). */
  readonly refusedMessages: RefusedMessages;
  /** Hours a move to another day waits for the client (src/policy/dispatch.ts). */
  readonly moveProposalHours: number;
  /** Days after a first fit a client may claim the fit guarantee (src/policy/fit-guarantee.ts). */
  readonly guaranteeDays: number;
  /** The low rating, the technician's average and the days to rate a visit (src/policy/ratings.ts). */
  readonly ratings: Ratings;
  readonly creditReminderDays: CreditReminderDays;
  /** Days after a fit that the client's check-ins go (src/policy/follow-ups.ts). */
  readonly checkInDays: CheckInDays;
  readonly callTimes: CallTimes;
  readonly promotionTimes: PromotionTimes;
  readonly personLimits: PersonLimits;
  /** How many words of one visit a technician may send its client (src/policy/technician-words.ts). */
  readonly technicianWords: number;
  /** Days after the welcome that someone who wears their own hair patch is nudged (src/policy/own-patch.ts). */
  readonly ownPatchNudgeDays: number;
  /** How long a patch we did not supply is worn, and when Care call before it ends (src/policy/current-patch.ts). */
  readonly patchWear: PatchRule;
  /** Fits a month before a referrer's next grant is held (src/policy/fraud-holds.ts). */
  readonly referralMonthlyCap: number;
  /** Days between one number's try-on looks (src/policy/tryon-delivery.ts). */
  readonly tryonLookDays: number;
  /** Days between one client's sends of a cohort template (src/policy/cohort-messages.ts). */
  readonly cohortMessageDays: number;
  /** Days after a library file was last checked that it is due another (src/policy/library.ts). */
  readonly libraryCheckDays: number;
  readonly stockWatch: StockWatch;
  readonly stockUsage: StockUsage;
  readonly stockQuality: StockQuality;
  readonly cycleCounts: CycleCounts;
  readonly kitCheck: KitCheck;
  /** Days of a supplier's history the scorecard reads (src/policy/supplier-scorecard.ts). */
  readonly scorecardDays: number;
  readonly forecastAssumptions: ForecastAssumptions;
}

/** What one input is at this moment, and whether anybody set it. */
interface SettingState {
  readonly setting: OpsSetting;
  readonly value: SettingValue;
  /** Null while the committed default is in force. */
  readonly setBy: string | null;
  readonly setAt: string | null;
}

type Row = { name: string; value: string; set_by: string; set_at: string };

// Object.fromEntries cannot know each entry's own type; the register pairs every name with its own default.
const fallbacks = (): OpsValues =>
  Object.fromEntries(OPS_SETTINGS.map((setting) => [setting.name, setting.fallback])) as OpsValues;

/** The committed defaults, which are what runs while nothing is set. */
export const COMMITTED: OpsInputs = shape(fallbacks());

/** The register's names against the fields the code reads them by. */
function shape(values: OpsValues): OpsInputs {
  return {
    bookingRules: values.booking_rules,
    sameDayBooking: values.same_day_booking,
    workingHours: values.working_hours,
    driveEstimate: values.drive_estimate,
    technicianRadiusKm: values.technician_radius_km,
    oneVisitMinutes: values.one_visit_minutes,
    allotment: values.allotment,
    steering: values.steering,
    driveTimes: values.drive_times,
    driveLearning: values.drive_learning,
    checkinRadiusM: values.checkin_radius_m,
    checkinRadiusApproximateM: values.checkin_radius_approximate_m,
    noShowWaitMin: values.no_show_wait_min,
    phoneClock: values.phone_clock,
    changeNoticeHours: values.change_notice_hours,
    lateChangeCharges: values.late_change_charge,
    noShowCharges: values.no_show_charge,
    noShowWaiver: values.no_show_waiver,
    disputeWindowDays: values.dispute_window_days,
    addressUnlockHour: values.address_unlock_hour,
    reminderHour: values.reminder_hour,
    taskSlaHours: values.task_sla_hours,
    nextVisitDays: values.booking_days,
    paymentHold: values.payment_hold,
    technicianWork: values.technician_work,
    referralReward: values.referral_reward,
    paymentLinks: values.payment_links,
    arrivalNoticeMin: values.arrival_notice_min,
    leaveNoticeMin: values.leave_notice_min,
    dayAheadHour: values.day_ahead_hour,
    halfDayLeaveHours: values.half_day_leave_hours,
    refusedMessages: values.refused_messages,
    moveProposalHours: values.move_proposal_hours,
    guaranteeDays: values.guarantee_days,
    ratings: values.ratings,
    creditReminderDays: values.credit_reminder_days,
    checkInDays: values.check_in_days,
    callTimes: values.call_hours,
    promotionTimes: values.promotion_hours,
    personLimits: values.person_limits,
    technicianWords: values.technician_words,
    patchWear: values.patch_wear,
    ownPatchNudgeDays: values.own_patch_nudge_days,
    referralMonthlyCap: values.referral_monthly_cap,
    tryonLookDays: values.tryon_look_days,
    cohortMessageDays: values.cohort_message_days,
    libraryCheckDays: values.library_check_days,
    leadRules: values.lead_follow_up,
    adLimits: values.ad_limits,
    stockWatch: values.stock_watch,
    stockUsage: values.stock_usage,
    stockQuality: values.stock_quality,
    cycleCounts: values.cycle_counts,
    kitCheck: values.kit_check,
    scorecardDays: values.scorecard_days,
    forecastAssumptions: values.forecast_assumptions,
    careHours: values.care_times,
    whatsappMenu: values.whatsapp_menu.new_people,
    remedyLimit: values.remedy_limit,
    lostAfterDays: values.lost_after_days,
    taskLapseDays: values.task_lapse_days,
    poSecondApprovalAboveRupees: values.po_second_approval_above_rupees,
    poRupeesToOne: values.po_rupees_to_one,
    poOwnApproval: values.po_own_approval.drafter,
    customOrderGraceDays: values.custom_order_grace_days,
    planningPeriodDays: values.planning_period_days,
    planningHorizonPeriods: values.planning_horizon_periods,
  };
}

/**
 * A stored figure, if the register still allows it. A name the register has
 * since dropped, malformed JSON, or a figure now outside its bounds are all
 * ignored in favour of the committed default: the store is edited by people,
 * and a row left behind by an earlier register must not decide anything.
 */
function storedValue(
  name: string,
  stored: unknown,
  log?: Logger,
): { name: OpsSettingName; value: SettingValue } | null {
  const setting = settingNamed(name);
  if (setting === undefined) return null;
  const checked = checkValue(setting, fittedToRegisterKeys(setting, stored));
  if (!checked.ok) {
    log?.warn("ops_setting_ignored", {
      setting: setting.name,
      fields: checked.refusals.map((refusal) => refusal.field),
    });
    return null;
  }
  return { name: setting.name as OpsSettingName, value: checked.value };
}

const parsedOrNull = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
};

/**
 * A stored closed set, fitted to the keys the register has now. A key added
 * since the row was saved, such as a new task group, takes its committed
 * figure; a key since removed is left out; the keys ops set keep theirs.
 */
function fittedToRegisterKeys(setting: OpsSetting, stored: unknown): unknown {
  if (setting.keys === null || setting.keys === "open" || typeof setting.fallback !== "object") return stored;
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return stored;
  const registerKeys: readonly string[] = setting.keys;
  const stillKept = Object.entries(stored).filter(([key]) => registerKeys.includes(key));
  return { ...setting.fallback, ...Object.fromEntries(stillKept) };
}

/** The inputs a snapshot holds: its JSON object of each name with its value, the committed figure for the rest. */
function resolve(snapshot: string, log?: Logger): OpsInputs {
  const values = fallbacks();
  const stored = parsedOrNull(snapshot);
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return shape(values);
  // Each value is checked against its own input's register entry (storedValue), so it is that input's type.
  const byName: Record<OpsSettingName, SettingValue> = values;
  for (const [name, value] of Object.entries(stored)) {
    const accepted = storedValue(name, value, log);
    if (accepted !== null) byName[accepted.name] = accepted.value;
  }
  return shape(values);
}

/**
 * The inputs in force. `log`, the caller's, hears of a stored figure ignored and of a store that cannot be read; with
 * none, both are passed over in silence.
 */
export type ReadOpsInputs = (db: D1Database, now: Date, log?: Logger) => Promise<OpsInputs>;

const ROWS = "SELECT name, value, set_by, set_at FROM ops_settings";
const SNAPSHOT = "SELECT inputs FROM ops_settings_snapshot WHERE id = 1";
/** Migration 0054's triggers run the same statement after every change to ops_settings. */
const REBUILD = `INSERT OR REPLACE INTO ops_settings_snapshot (id, inputs)
  SELECT 1, json_group_object(name, json(value)) FROM ops_settings RETURNING inputs`;

/** The snapshot as it stands, built again from the rows if it has gone missing. */
async function snapshot(db: D1Database): Promise<string> {
  const held = await db.prepare(SNAPSHOT).first<{ inputs: string }>();
  if (held !== null) return held.inputs;
  const rebuilt = await db.prepare(REBUILD).first<{ inputs: string }>();
  return rebuilt?.inputs ?? "{}";
}

/**
 * The store as it is now, straight from D1. For a queue consumer or a
 * scheduled pass, which runs once a message and has no isolate worth caching
 * in; a route uses createCachedOpsInputs instead.
 */
export const readOpsInputs: ReadOpsInputs = async (db, _now, log) => {
  try {
    return resolve(await snapshot(db), log);
  } catch (error) {
    log?.error("ops_settings_unreadable", { error });
    return COMMITTED;
  }
};

/** Counts the rule changes this isolate made: each cached copy older than the latest is read again. */
let changes = 0;

/**
 * The store, remembered for a minute at a time within one isolate. A failure
 * is never remembered as a value: the last good read stands if there is one,
 * and the committed defaults if there is not, so an unreachable store is a
 * stale number and never a missing one.
 */
export function createCachedOpsInputs(): ReadOpsInputs {
  let held: { readonly at: number; readonly change: number; readonly inputs: OpsInputs } | undefined;
  return async (db, now, log) => {
    const at = now.getTime();
    if (held?.change === changes && at - held.at < SETTINGS_TTL_MS) return held.inputs;
    try {
      const inputs = resolve(await snapshot(db), log);
      held = { at, change: changes, inputs };
      return inputs;
    } catch (error) {
      log?.error("ops_settings_unreadable", { error });
      return held?.inputs ?? COMMITTED;
    }
  };
}

/** Has every copy this isolate holds read the store again: the request that changed a rule calls it. */
export function forgetOpsInputs(): void {
  changes += 1;
}

/** Every input with what it is now and who set it, for the console's Rules panel. */
export async function settingStates(db: D1Database): Promise<SettingState[]> {
  const { results } = await db.prepare(ROWS).all<Row>();
  const rows = new Map(results.map((row) => [row.name, row]));
  return OPS_SETTINGS.map((setting) => {
    const row = rows.get(setting.name);
    const stored = row === undefined ? null : storedValue(row.name, parsedOrNull(row.value));
    if (row === undefined || stored === null) {
      return { setting, value: setting.fallback, setBy: null, setAt: null };
    }
    return { setting, value: stored.value, setBy: row.set_by, setAt: row.set_at };
  });
}

/**
 * Sets one input, or, with a null value, puts the committed default back. The
 * change and its audit entry go in one batch, so a change that is not recorded
 * does not happen (ADR 0031). `was` is read first only to record what it was.
 */
export async function setOpsSetting(
  db: D1Database,
  input: {
    readonly setting: OpsSetting;
    readonly value: SettingValue | null;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<void> {
  const { setting, value, actor, requestId, now } = input;
  const states = await settingStates(db);
  const was = states.find((state) => state.setting.name === setting.name);
  // OR REPLACE, not an upsert: SQLite runs a trigger's statements under the conflict policy of the statement that
  // fired it, and under an upsert's the snapshot trigger's own OR REPLACE refused a second change of the same rule.
  const change =
    value === null
      ? db.prepare("DELETE FROM ops_settings WHERE name = ?1").bind(setting.name)
      : db
          .prepare("INSERT OR REPLACE INTO ops_settings (name, value, set_by, set_at) VALUES (?1, ?2, ?3, ?4)")
          .bind(setting.name, JSON.stringify(value), actor.id, now.toISOString());

  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "setting.change",
        subject: { kind: "setting", id: setting.name },
        requestId,
        detail: {
          from: JSON.stringify(was?.value ?? setting.fallback),
          to: value === null ? JSON.stringify(setting.fallback) : JSON.stringify(value),
          reset: value === null,
        },
      },
      now,
    ),
    change,
  ]);
}
