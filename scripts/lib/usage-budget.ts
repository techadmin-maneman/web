// Two budgets. R2's: what the try-on can store and ask of it at the ceilings in each environment's config, with the
// share set aside for clients' photographs and referral cards, priced a month at R2's rates past its free allowance
// (docs/decisions/0194-the-build-on-workers-paid.md). test/node/tooling/usage-budget.test.ts holds it to
// R2_MONTHLY_BUDGET_USD, so a ceiling may rise if what it costs is accepted. And the reads: what one request to a route, one console board or one cron run may
// read, which the soak and test/worker/jobs/cron-reads.test.ts hold them to, so work grows with what it handles and
// not with the history behind it.
//
// Staging and production share one Cloudflare account, and so one allowance.

import {
  POLL_DELAY_SECONDS,
  POLL_SLOWDOWN_AFTER_MS,
  RENDER_ATTEMPTS,
  RENDER_GIVE_UP_MS,
} from "../../src/config/pipeline.ts";
import { MAX_COPY_BYTES, MAX_RESULT_BYTES, MAX_UPLOAD_BYTES, PHOTO_RETENTION_MS } from "../../src/config/tryon.ts";
import { PHOTO_SHARE_BYTES } from "../../src/policy/storage-share.ts";

/** R2's free allowance of Standard storage, per Cloudflare's pricing pages. */
export const R2_FREE_ALLOWANCE = {
  /** 10 GB-month, counted in decimal gigabytes, which is the smaller reading. */
  r2StorageBytes: 10 * 1e9,
  r2ClassAPerMonth: 1_000_000,
  r2ClassBPerMonth: 10_000_000,
} as const;

/** What R2 bills past the allowance, in US dollars: a GB-month stored, and a million of each class of operation. */
export const R2_RATES = { storageGbMonth: 0.015, classAMillion: 4.5, classBMillion: 0.36 } as const;

/** What R2 may cost a month at every ceiling: half the account's $10 budget alert (docs/decisions/0112-workers-paid.md). */
export const R2_MONTHLY_BUDGET_USD = 5;

/**
 * The photographs' and cards' share of the same allowance (docs/decisions/0039-phase-2-budget.md).
 * They have no ceiling in config, so their share is set aside here.
 */
export const PHOTO_ALLOWANCE = {
  /** Clients' photographs, which are never deleted, and referral cards: the storage meter's share. */
  r2StorageBytes: PHOTO_SHARE_BYTES,
  r2ClassAPerMonth: 100_000,
  r2ClassBPerMonth: 1_000_000,
} as const;

/**
 * Every job with nothing to do: measured at about 70 rows, and 150 in the evening, when the reminders look for
 * tomorrow's visits and the next services falling due, however long the tables grow (November 2026; 100 when this was
 * first set in October, and grown as jobs were added). Every query on the cron's path searches an index that holds
 * only the rows still waiting (test/node/database/query-plans.test.ts), and test/worker/jobs/cron-reads.test.ts
 * measures every job against a history, and against twice that history. The allowance is above that: each
 * read added to the cron raises it by the rows it reads, with its reason here, as the evening's lock reads one each run (src/domain/booking/allotment-lock.ts),
 * the HR sync's look for leave waiting reads a few (src/domain/hr/leave-push.ts), and the evening's four nudges
 * (src/domain/visits/nudges.ts), the consultation's reminder (src/domain/messages/visit-messages.ts), the minute's
 * look at the phones that ring for a message (src/domain/care/message-alerts.ts), the chats to make leads of
 * (src/domain/care/leads-from-chats.ts), the payouts whose fee is unread (src/domain/money/razorpay-settlements.ts),
 * the ad accounts' last read (src/domain/money/ad-spend.ts), the records merged in the last day
 * (src/domain/merging/late-rows.ts), looked at twice, for their rows and for their files, the photographs of chats still to come or left (src/domain/care/chat-photos.ts),
 * the staff whose leads another must have (src/domain/leads/lead-owners.ts), the last few days' fits with no Care
 * person (src/domain/care/care-people.ts), and those welcomed to a service of their own hair patch
 * (src/domain/visits/own-patch-messages.ts), and the cancelled fits whose advance is still to give back
 * (src/domain/money/advance-links.ts), and the evening's look for tasks done about strangers' chats it deletes
 * (src/domain/privacy/retention.ts), six rows, and the custom orders' payments whose fit was invoiced without them
 * (src/domain/books/books-custom-orders.ts), two, and the payments with no client, which Finance is told of to record
 * by hand (src/domain/books/books-sync-payments.ts), one, and whether WhatsApp has approved the messages a run may write
 * (src/domain/messages/template-rows.ts), three rows in a daytime run and twenty-one in an evening one, read a few more;
 * and the timed flows (src/domain/flows/pass.ts), about 210 rows in an evening run, for each job its flows' steps and two
 * or three rows a statement that finds nobody, whatever the history, and two more for each version of a flow its runs
 * may still be on; and the refunds the system owes, and those that have waited an hour
 * (src/domain/money/refunds-owed.ts), fourteen;
 * and beside it, each job's own record, its lease taken and its outcome noted,
 * and the hour's look for a job missed: about four rows a job, whatever the history
 * (docs/decisions/0195-the-cron-a-job-at-a-time.md). An evening run over the test's history read 818 rows with 90 jobs
 * (23 December 2026), which leaves ten;
 * and the call library's own item made again (src/domain/calls/library-own.ts), about thirty rows, and one more for each
 * pincode served.
 */
export const cronRowsReadPerQuietRun = (jobs: number): number => 500 + 4 * jobs;
/**
 * The most statements one minute's run may send D1, its own record's included: a fifth of the 1,000 an invocation may
 * send, so a job that loops over a table fails here before it fails in a run.
 * test/worker/jobs/cron-reads.test.ts holds every minute of the hour to it, over a history, with one flow of ops' own that
 * calls: the busiest sends 172 (23 December 2026), and each more such flow about three.
 */
export const CRON_STATEMENTS_PER_RUN = 200;

/**
 * What one load of each of the console's two boards reads. Measured on staging with 31 visits in the
 * board's week: a board load read 484 rows, about 66 and 13.5 for each visit, and a look at Tasks 364.
 * test/worker/jobs/cron-reads.test.ts holds one load of each, and one look at the version, to the figures below. A visit
 * worked through, whose card has everything on it (two answers on each kind of message, an invite, a credit, every step
 * of the technician's), reads 19.5, two of them for whether it was booked or moved on a call; one that was reads a little
 * more, for the call. The look at Tasks was at 400 before the two queues of who was told on a call that WhatsApp will confirm
 * (docs/decisions/0476-a-visit-moved-on-a-call.md): four each, however long the history.
 */
export const BOARD_ROWS_READ_FIXED = 70;
export const BOARD_ROWS_READ_PER_VISIT = 20;
export const BOARD_VERSION_ROWS_READ = 10;
export const TASKS_ROWS_READ_PER_LOOK = 408;
/** And for each lead of its last week, called or not: 14 when measured (test/worker/leads/lead-reads.test.ts). */
export const TASKS_ROWS_READ_PER_NEW_LEAD = 16;
/**
 * What one look at Leads reads (src/domain/leads/lead-list.ts), which an open page does each minute: the page of fifty it
 * draws, 1,857 rows when measured with whether each one's number is checked (about a row each, ADR 0419), and each
 * person on record, a lead with a full history at 53 rows when measured, with when one of us last wrote to one with a
 * follow-up, which a message answers.
 * test/worker/leads/lead-reads.test.ts holds it to these.
 */
export const LEADS_ROWS_READ_FIXED = 1900;
export const LEADS_ROWS_READ_PER_PERSON = 56;
/**
 * What finding a city of India reads (src/domain/clients/india-cities.ts): three rows a district of the 785 India Post
 * lists, 2,432 when measured. And what a look at the waitlist, at who waits for one city or at Served reads, for each
 * person on record: for one waiting by a city alone, 16 rows on its names and 19 on Served when measured; on the list
 * eight, and 37, a row a state, for each city that is not ours and was given with no pincode.
 * test/worker/ops/city-reads.test.ts holds each to these.
 */
export const CITIES_TO_FIND_ROWS_READ = 3000;
export const WAITLIST_ROWS_READ_FIXED = 400;
export const WAITLIST_ROWS_READ_PER_PERSON = 20;
/** How far past what a board load or a look at Leads was measured to read one may go while a release soaks. */
const BOARD_READS_MARGIN = 2;
/**
 * The most rows a request to a route may read, on average while a release soaks, before it is rolled back. The
 * dispatch board's grows with the visits in the busiest week it shows, and Leads' and the waitlist's with the people on
 * record. A look at
 * Tasks reads its queues' first pages, however long they are, and each lead of the last week. A route not named has
 * OTHER_ROUTE_ROWS_READ, several times what the busiest of them read when measured.
 */
export function routeRowsRead(size: {
  readonly boardVisits: number;
  readonly people: number;
  /** The leads of the last week, as Tasks reads them (NEW_LEAD_TASK_DAYS, src/policy/leads.ts). */
  readonly newLeads: number;
}): Readonly<Record<string, number>> {
  const waiting = WAITLIST_ROWS_READ_FIXED + WAITLIST_ROWS_READ_PER_PERSON * size.people;
  return {
    "/api/dispatch": BOARD_READS_MARGIN * (BOARD_ROWS_READ_FIXED + BOARD_ROWS_READ_PER_VISIT * size.boardVisits),
    "/api/cities/to-find": CITIES_TO_FIND_ROWS_READ,
    "/api/leads/find": BOARD_READS_MARGIN * (LEADS_ROWS_READ_FIXED + LEADS_ROWS_READ_PER_PERSON * size.people),
    "/api/tasks": TASKS_ROWS_READ_PER_LOOK + TASKS_ROWS_READ_PER_NEW_LEAD * size.newLeads,
    "/api/service-area": waiting,
    "/api/waitlist": waiting,
    "/api/waitlist/people": waiting,
  };
}
export const OTHER_ROUTE_ROWS_READ = 300;

/** A visit's photographs: five before and five after, each re-encoded on the phone to about 250 KB. */
export const PHOTOS_PER_VISIT = 10;
export const PHOTO_BYTES = 250_000;
/** Each photograph's thumbnail, which the phone encodes to about 32 KB (docs/decisions/0093-the-storage-meter.md). */
export const THUMBNAIL_BYTES = 32_000;
/** Referral cards: one 1200×630 JPEG of at most 300 KB per referrer, for up to a thousand referrers. */
export const REFERRAL_CARDS_BYTES = 1_000 * 300_000;
/**
 * A client's kept try-on (docs/decisions/0084-a-clients-try-on-is-kept.md): the small copy of their photograph, for
 * good, and the look until their first fit is photographed, which for a client never fitted is for good as well.
 */
export const KEPT_TRY_ON_BYTES = MAX_COPY_BYTES + MAX_RESULT_BYTES;

/**
 * How many visits fit in the photographs' R2 share, after the referral cards. A client keeps one try-on, and every client
 * has booked a visit, so at worst each visit is a new client's and brings one kept try-on with its photographs.
 */
export function photoRunwayVisits(keptTryOnBytes: number = KEPT_TRY_ON_BYTES): number {
  const perVisit = PHOTOS_PER_VISIT * (PHOTO_BYTES + THUMBNAIL_BYTES) + keptTryOnBytes;
  return Math.floor((PHOTO_ALLOWANCE.r2StorageBytes - REFERRAL_CARDS_BYTES) / perVisit);
}
const DAYS_PER_MONTH = 31;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The sweeper runs every 5 minutes, so a photo can outlive its retention by one run. */
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

export interface Ceilings {
  readonly renderDaily: number;
  readonly uploadDaily: number;
  readonly resultReadDaily: number;
  readonly resultRetentionDays: number;
}

/** The polls of a job followed to its give-up time on every render it may take, without the final one past it. */
export function pollsPerRender(): number {
  const earlyPolls = Math.ceil(POLL_SLOWDOWN_AFTER_MS / 1000 / POLL_DELAY_SECONDS.early);
  const latePolls = Math.ceil((RENDER_GIVE_UP_MS - POLL_SLOWDOWN_AFTER_MS) / 1000 / POLL_DELAY_SECONDS.late);
  return (earlyPolls + latePolls) * RENDER_ATTEMPTS;
}

export interface Usage {
  readonly r2StorageBytes: number;
  readonly r2ClassAPerMonth: number;
  readonly r2ClassBPerMonth: number;
}

export function worstCaseUsage(environments: readonly Ceilings[]): Usage {
  let storage = 0;
  let classA = 0;
  let classB = 0;
  for (const ceilings of environments) {
    // Stored at any moment: each day's results for the retention period, each day's photos for about an hour, and
    // each photo's small copy for the hour and then as long as its look. A client's kept try-on is held
    // for good, so it is paid from the photographs' share (photoRunwayVisits).
    const hour = PHOTO_RETENTION_MS + SWEEP_INTERVAL_MS;
    storage += ceilings.renderDaily * ceilings.resultRetentionDays * MAX_RESULT_BYTES;
    storage += (ceilings.uploadDaily * MAX_UPLOAD_BYTES * hour) / DAY_MS;
    storage += (ceilings.uploadDaily * MAX_COPY_BYTES * (ceilings.resultRetentionDays * DAY_MS + hour)) / DAY_MS;
    // Writes: one per photo, one per copy, one per result, and one per look kept by moving it. Reads: the photo once
    // per render, each result read, and each look kept.
    classA += DAYS_PER_MONTH * (2 * ceilings.uploadDaily + 2 * ceilings.renderDaily);
    classB += DAYS_PER_MONTH * (2 * ceilings.renderDaily + ceilings.resultReadDaily);
  }
  return {
    r2StorageBytes: storage,
    r2ClassAPerMonth: classA,
    r2ClassBPerMonth: classB,
  };
}

/** What a month of `usage` costs, in US dollars, with the photographs' share beside it: nothing within the allowance. */
export function monthlyCostUsd(usage: Usage, reserved: Usage = PHOTO_ALLOWANCE): number {
  const past = (used: number, set: number, allowance: number) => Math.max(0, used + set - allowance);
  const free = R2_FREE_ALLOWANCE;
  return (
    (past(usage.r2StorageBytes, reserved.r2StorageBytes, free.r2StorageBytes) / 1e9) * R2_RATES.storageGbMonth +
    (past(usage.r2ClassAPerMonth, reserved.r2ClassAPerMonth, free.r2ClassAPerMonth) / 1e6) * R2_RATES.classAMillion +
    (past(usage.r2ClassBPerMonth, reserved.r2ClassBPerMonth, free.r2ClassBPerMonth) / 1e6) * R2_RATES.classBMillion
  );
}

/** A line saying what the month would cost, where it is past the budget; empty within it. */
export function overBudget(usage: Usage, reserved: Usage = PHOTO_ALLOWANCE): string[] {
  const cost = monthlyCostUsd(usage, reserved);
  return cost <= R2_MONTHLY_BUDGET_USD
    ? []
    : [
        `R2 would cost $${cost.toFixed(2)} a month at the ceilings, past the budget of $${String(R2_MONTHLY_BUDGET_USD)}`,
      ];
}
