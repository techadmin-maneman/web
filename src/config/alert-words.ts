// The words each alert tells ops (docs/decisions/0067-alerts-and-silent-failures.md), one template for each kind, kept
// together so they are read and changed as the console's own words are. Each says what to do first, then why, and
// last the IDs and days to act on: never a client's name, number or address, since the chat that hears them is
// outside the console. The kinds are src/policy/alerts.ts's.

import { fullDate } from "@maneman/web-kit/dates";
import { amountOf } from "@maneman/web-kit/figures";
import { MONEY_ALERT_WORDS } from "./alert-words-money.ts";
import { WEBHOOK_NAMES, type Webhook } from "./webhook-names.ts";

export const ALERT_WORDS = {
  // Bookings and visits.
  booked_unassigned: (a: { readonly day: string; readonly visit: string }) =>
    `Give the visit on ${fullDate(a.day)} a technician on the board: its own was switched off. Visit ${a.visit}.`,
  visit_not_begun: (a: { readonly visit: string; readonly start: string; readonly arrival: number }) =>
    `Call the technician of visit ${a.visit} now, and the client: it started at ${a.start} and nobody has checked in ` +
    `${String(a.arrival)} minutes on, so the client is waiting.`,
  unassigned_visit: (a: { readonly visit: string }) =>
    `Send a technician to visit ${a.visit} from the Dispatch board: it is today, and has none.`,
  city_uncovered: (a: { readonly city: string; readonly pincodes: number }) =>
    `Add a technician in ${a.city}, or stop serving its ${String(a.pincodes)} pincodes in Areas: nobody there can ` +
    "take a visit, so the site shows every day full.",
  /** A city's drafts on a day not re-planned this hour: each keeps its technician for now. */
  replan_failed: (a: { readonly city: string; readonly day: string }) =>
    `Look at ${a.city}'s drafts for ${fullDate(a.day)} on Dispatch: they were not re-planned this hour, so each ` +
    "keeps its technician for now.",
  /** A draft its technician's day no longer has room for, as after leave laid over it, given to nobody else. */
  draft_stranded: (a: {
    readonly technician: string;
    readonly day: string;
    readonly start: string;
    readonly visit: string;
  }) =>
    `Give the ${a.start} visit on ${fullDate(a.day)} another technician on Dispatch, or call the client to move it: ` +
    `${a.technician}'s day no longer has room for it, and the re-plan could give it to nobody else. Visit ${a.visit}.`,
  /** A drive on a technician's day that Google says has too little room, fixed as it stands. */
  leg_short: (a: { readonly technician: string; readonly day: string; readonly to: string; readonly short: number }) =>
    `Shift a visit or call the client on Dispatch: ${a.technician}'s drive to the ${a.to} visit on ${fullDate(a.day)} ` +
    `runs ${String(a.short)} min past the time free before it, by Google's traffic.`,
  pincodes_unreached: (a: { readonly city: string; readonly pincodes: number }) =>
    `Set a technician's home or reach in ${a.city}, or stop serving them in Areas: ${String(a.pincodes)} served ` +
    "pincodes are out of every technician's reach, so clients there are offered no start.",
  launch_held: (a: { readonly city: string; readonly day: string; readonly notReady: boolean }) =>
    a.notReady
      ? `Train a technician to fit or set up a stockroom in ${a.city}, or cancel the launch in Areas: its pincodes ` +
        `were due to be served on ${a.day}, and the city was not ready.`
      : `Add a technician in ${a.city} or mark one's training done, or cancel the launch in Areas: its pincodes were ` +
        `due to be served on ${a.day}, and nobody there could take a visit.`,
  fully_booked: (a: { readonly city: string; readonly days: number }) =>
    `Add a technician or open more hours in ${a.city}: the site has no window open in the next ${String(a.days)} ` +
    "days there, and sends clients to WhatsApp.",
  credit_visit_without_credit: (a: { readonly booking: string }) =>
    `Decide whether to charge for booking ${a.booking}: it was booked on a visit credit the client no longer had.`,
  replaced_after_begun: (a: { readonly visit: string; readonly booking: string }) =>
    `Ask the client which visit to keep: they moved visit ${a.visit} to booking ${a.booking} after its technician ` +
    "began it, so both stand.",
  unbooked_hold: (a: { readonly booking: string; readonly reason: string }) =>
    `Book or refund booking ${a.booking}: it was paid for, or booked free, and is neither half an hour on ` +
    `(${a.reason}).`,
  hair_profile_from_older: (a: { readonly client: string; readonly version: string }) =>
    `Check client ${a.client}'s hair profile against the version before it: a technician based version ` +
    `${a.version} on an older one.`,

  ...MONEY_ALERT_WORDS,

  books_customer_erasure: (a: { readonly customer: string; readonly client: string; readonly tries: string }) =>
    `In Books, delete customer ${a.customer}, or, where an invoice names it, rename it "Erased client", clear its ` +
    `contact persons, numbers, e-mail and addresses, and mark it inactive: Books would not erase it after ` +
    `${a.tries}. Erased client ${a.client}.`,
  crm_contact_erasure: (a: { readonly contact: string; readonly client: string; readonly tries: string }) =>
    `In the CRM, clear Contact ${a.contact}'s name, numbers, e-mail and addresses, delete it and empty it from the ` +
    `recycle bin: the CRM would not erase it after ${a.tries}. Erased client ${a.client}.`,

  // Stock.
  low_stock: (a: {
    readonly item: string;
    readonly at: string;
    readonly held: number;
    readonly unit: string;
    readonly level: number;
  }) =>
    `Record a transfer or a delivery of ${a.item} for ${a.at} on the Stock page: ${amountOf(a.held, a.unit)} left, ` +
    `at or below its level of ${String(a.level)}.`,
  kit_short: (a: {
    readonly kit: string;
    readonly span: "tomorrow" | "the week";
    readonly lacks: string;
    readonly source: string | null;
    readonly nowhere: readonly string[];
  }) =>
    `Send the top-up waiting on the Supply plan: technician ${a.kit}'s kit is short for ${a.span} of ${a.lacks}.` +
    (a.nowhere.length === 0
      ? ""
      : ` ${a.source ?? "Its stockroom"} can't cover ${a.nowhere.join(", ")}: order or move one.`),
  photos_unavailable: (a: { readonly phase: "before" | "after"; readonly day: string; readonly reached: number }) =>
    `Check the ${a.phase} photographs of the visit on ${fullDate(a.day)}: the technician's camera would not open, and ` +
    `${String(a.reached)} of 5 reached us.`,
  // A technician's SOS (docs/decisions/0248-safety.md): urgent, paged at once.
  sos: (a: { readonly technician: string; readonly visit: string | null }) =>
    `SOS from ${a.technician}${a.visit === null ? "" : ` on visit ${a.visit}`}: call them now. ` +
    "Where they are is on the console's banner.",
  sos_safe: (a: { readonly technician: string }) =>
    `${a.technician} says they are safe after their SOS. Mark it handled on the console once you have spoken to them.`,
  fit_undone: (a: { readonly visit: string }) =>
    `Check the hair patch is back in the kit: it was recorded as fitted, but the visit now says no fit today, so ` +
    `nothing will be charged. Visit ${a.visit}.`,
  fit_without_piece: (a: {
    readonly day: string;
    readonly item: string;
    readonly city: string;
    readonly quickest: string;
  }) => `Move or order ${a.item} for the fit on ${a.day}: none is in ${a.city} or on its way; ${a.quickest}.`,
  stock_expiring: (a: { readonly place: string; readonly days: number; readonly lots: string }) =>
    `Use first, move or write off on the Stock page what expires in ${a.place} within ${String(a.days)} days: ` +
    `${a.lots}.`,
  transfer_overdue: (a: {
    /** "3 bottles of Solvent", or "4 items" of one delivery. */
    readonly what: string;
    readonly from: string;
    readonly to: string;
    readonly day: string;
  }) =>
    `Receive or send back on the Stock page the ${a.what} sent from ${a.from} to ${a.to} on ${a.day}, still on the way.`,
  count_differs: (a: { readonly place: string; readonly lines: number }) =>
    `Sign off ${a.place}'s count on Counts: it still differs on ${String(a.lines)} after a recount.`,

  // Clients' records elsewhere.
  crm_contact_update: (a: { readonly client: string; readonly attempts: number; readonly reason: string }) =>
    `Update client ${a.client}'s CRM lead by hand: their new number, city or invite did not reach it after ` +
    `${String(a.attempts)} attempts (${a.reason}).`,
  crm_lead: (a: { readonly lead: string; readonly attempts: number; readonly reason: string }) =>
    `Send lead ${a.lead} again from Tasks once Zoho is back: it did not reach the CRM after ` +
    `${String(a.attempts)} attempts (${a.reason}).`,
  crm_erasure: (a: {
    readonly person: string;
    readonly why: "erased" | "merged";
    readonly attempts: number;
    readonly reason: string;
  }) =>
    (a.why === "merged"
      ? `Send merged record ${a.person}'s second CRM lead to be blanked again from Tasks, or blank it by hand and mark it done there: `
      : `Send person ${a.person}'s erasure again from Tasks, or blank their CRM record by hand and mark it done there: `) +
    `it failed ${String(a.attempts)} times (${a.reason}).`,
  message_failed: (a: {
    /** By its ID, and what kind it is. */
    readonly message: string;
    readonly attempts: number;
    readonly detail: string;
    /** They asked us not to contact them, so nothing asks for a call. */
    readonly askedNot: boolean;
  }) =>
    `Send message ${a.message} again from Tasks${a.askedNot ? "" : ", or reach the client another way"}: it failed after ` +
    `${String(a.attempts)} attempts (${a.detail}).`,
  deletion_waiting: (a: {
    readonly request: string;
    readonly by: string;
    readonly waited: number;
    readonly within: number;
  }) =>
    `Decide deletion request ${a.request} by ${fullDate(a.by)}: it has waited ${String(a.waited)} of its ` +
    `${String(a.within)} days.`,
  technician_code_refused: (a: { readonly technician: string; readonly reason: string }) =>
    `Technician ${a.technician} was refused a login code: ${a.reason}`,

  // The system.
  vendor_down: (a: { readonly vendor: string; readonly since: string; readonly failures: number }) =>
    `Check ${a.vendor}'s status: it has failed ${String(a.failures)} times in a row since ${a.since}. Its work waits, ` +
    "and goes on by itself once it answers.",
  conversions_held: (a: { readonly platform: string; readonly error: string }) =>
    `Check ${a.platform}'s conversion secrets and our access to its account (go-live, "Attribution and conversions"): ` +
    `it refuses them (${a.error}). They wait, and go on by themselves once it takes them.`,
  usage_forget_held: (a: { readonly error: string }) =>
    `Set or check the Worker's PostHog key (go-live, "PostHog"): PostHog refuses it (${a.error}). ` +
    `Clients erased or who turned measurement off wait to be deleted there, and go by themselves once it takes it.`,
  usage_held: (a: { readonly error: string }) =>
    `Check PostHog's project token (go-live, "PostHog"): it refuses it (${a.error}). The milestones wait, and go on ` +
    `by themselves once it takes them.`,
  signals_held: (a: { readonly platform: string; readonly error: string }) =>
    `Check ${a.platform}'s secrets for the try-on retargeting signal and our access to its account (go-live, ` +
    `"Try-on looks shared"): it refuses them (${a.error}). They wait, and go on by themselves once it takes them.`,
  audiences_held: (a: { readonly platform: string; readonly error: string }) =>
    `Check ${a.platform}'s Converted clients list, its secrets and our access to it (go-live, "Converted clients ` +
    `lists"): it refuses them (${a.error}). Adds and removals wait, and go on by themselves once it takes them.`,
  audiences_refused: (a: { readonly platform: string; readonly error: string }) =>
    `Check what ${a.platform} refuses of the Converted clients list (go-live, "Converted clients lists"): ` +
    `${a.error}. A client it refuses to add is not added; one it refuses to take off is tried again every 12 hours.`,
  conversions_chats_held: (a: { readonly error: string }) =>
    `Check Meta's click-to-WhatsApp conversion secrets and their WhatsApp permissions (go-live, ` +
    `"Click-to-WhatsApp ads' conversions"): Meta refuses them (${a.error}). Those clients' conversions go as any ` +
    `other's meanwhile.`,
  dead_letter: (a: { readonly what: string; readonly todo: string }) =>
    `${a.todo} (runbook, "A queue gave up"): ${a.what} was given up on after every try.`,
  login_codes_failing: (a: { readonly failed: number; readonly detail: string }) =>
    `Check the WhatsApp bridge now (runbook, "WhatsApp (Evolution) is down"): ${String(a.failed)} login codes ` +
    `failed to send in the last hour (the latest: ${a.detail}), so nobody can sign in.`,
  whatsapp_bridge: (a: { readonly fix: string; readonly detail: string }) =>
    `${a.fix} (runbook, "WhatsApp (Evolution) is down"): the WhatsApp bridge is not connected (${a.detail}), so no ` +
    "login code or message can be sent.",
  template_rows: (a: { readonly template: string | null; readonly fault: string }) =>
    a.template === null
      ? `Check the WhatsApp templates' tables are there and filled (runbook, "A WhatsApp template's rows are wrong"): ` +
        `${a.fault}. Meanwhile every message uses the code's own text.`
      : `Put the rows of WhatsApp template ${a.template} right (runbook, "A WhatsApp template's rows are wrong"): ` +
        `${a.fault}. Meanwhile its messages use the code's own text.`,
  instagram_unread: (a: { readonly detail: string }) =>
    `Check Instagram's messages (runbook, "Instagram's messages are not read"): ten reads in a row have fallen short ` +
    `(${a.detail}), so what people write there may not be in Chats. Answer them in Instagram's own app meanwhile.`,
  messages_unsent: (a: { readonly count: number }) =>
    `Replay the messages still worth sending once WhatsApp is back (runbook, "Replaying a failed message"): ` +
    `${String(a.count)} ${a.count === 1 ? "message" : "messages"} queued over a day ago never sent.`,
  turnstile_unavailable: (a: { readonly failed: number; readonly detail: string }) =>
    `Check Cloudflare's status and the API's Turnstile secret: Turnstile could not check ${String(a.failed)} ` +
    `visitors in the last hour (${a.detail}), so their bookings, try-ons and app logins were turned away.`,
  routes_refused: (a: { readonly detail: string }) =>
    `Check the Google key, its APIs and its quotas (provisioning, step 13a): Google refused the drive times ` +
    `(${a.detail}), so starts are held on our estimate alone.`,
  google_refused: (a: { readonly detail: string }) =>
    `Check the Google key, its APIs and its quotas (provisioning, step 13): Google refused the address search ` +
    `(${a.detail}), so clients' addresses get no pin.`,
  books_calls_high: (a: { readonly calls: number; readonly allowance: number }) =>
    `Slow what calls Books, or raise its plan (runbook, "Books calls run high"): ${String(a.calls)} of its ` +
    `${String(a.allowance)} API calls a day used today. Past them, invoices, receipts and documents fail until midnight.`,
  youcam_units_low: (a: { readonly units: number; readonly floor: number }) =>
    `Buy YouCam units before try-ons stop: ${String(a.units)} left, below the floor of ${String(a.floor)}.`,
  cron_job: (a: { readonly job: string; readonly runs: number; readonly reason: string }) =>
    `Look into the cron's ${a.job} job: it failed ${String(a.runs)} runs in a row (${a.reason}).`,
  cron_job_missed: (a: { readonly job: string; readonly since: string }) =>
    `Look into the cron's ${a.job} job (runbook, "Alerts and the cron"): it has not run well since ${a.since}.`,
  flow_stopped: (a: { readonly flow: string; readonly problem: string }) =>
    `Look into the "${a.flow}" WhatsApp flow (runbook, "Alerts and the cron"): ${a.problem}, so its timed messages ` +
    "are not all going.",
  flow_hours: (a: { readonly flow: string; readonly waiting: number }) =>
    `Change Call hours in Settings, or the call's hours or the wait before it in the "${a.flow}" WhatsApp flow ` +
    `(runbook, "Alerts and the cron"): they leave no time for the call, so it rings nobody, with ` +
    `${String(a.waiting)} in it now.`,
  messages_refused: (a: { readonly kind: string; readonly refused: number; readonly sent: number }) =>
    `Look into the ${a.kind} WhatsApp (runbook, "WhatsApp refused"): WhatsApp refused ${String(a.refused)} of the ` +
    `${String(a.sent)} sent in the last day, so most clients are not getting it. Its template may be filed as ` +
    "marketing, or the sender rated low; each refused message is a task for Care.",
  webhook_refused: (a: { readonly hook: Webhook; readonly times: number }) =>
    `Check the ${WEBHOOK_NAMES[a.hook]} webhook's secret now (runbook, "A webhook refused"): its last ` +
    `${String(a.times)} deliveries were refused as unsigned, so what it reports is not reaching us. A secret changed on ` +
    "one side only does this, as does someone posting to it.",
  checkout_failing: (a: { readonly times: number }) =>
    `Check that Razorpay Checkout loads in the client app now (runbook, "Checkout failing to load"): it failed to load ` +
    `for ${String(a.times)} clients within a quarter of an hour, so nobody can pay for a booking.`,
  look_photos_failing: (a: { readonly times: number }) =>
    `Check Cloudflare Images (runbook, "WhatsApp's try-on cannot read photos"): it failed on the last ` +
    `${String(a.times)} photos sent there, so nobody gets a look in WhatsApp. The month's free transformations may be spent.`,
  razorpay_event_failing: (a: { readonly event: string; readonly name: string; readonly attempts: number }) =>
    `Look into Razorpay event ${a.event} (${a.name}) now (runbook, "A queue gave up"): it failed to apply ` +
    `${String(a.attempts)} times and is being tried again, later each time; until it applies, the payment or refund it ` +
    "carries is not on our books.",
  cron_run_cut_short: (a: { readonly started: string }) =>
    `Look into the cron (runbook, "A cron run cut short"): the run started at ${a.started} never finished, so the ` +
    "jobs after where it stopped did not run.",
  maintenance: (a: { readonly since: string; readonly reason: string }) =>
    `Switch maintenance off once the restore is done (runbook, "Restoring D1"): the cron and the queues have stood ` +
    `still since ${a.since} (${a.reason}).`,
  backup_not_configured: () => `Set a backup key (runbook, "Restoring D1"): no weekly backup is written without one.`,
  backup_failed: (a: { readonly reason: string }) =>
    `Look into the weekly backup if it fails again within the hour (runbook, "From a weekly backup"): it failed ` +
    `(${a.reason}).`,
  analytics_copy_failed: (a: { readonly reason: string }) =>
    `Look into the reporting copy if it fails again within the hour: last night's failed (${a.reason}).`,
  analytics_totals: () =>
    "Check the reports before relying on them: last night's reporting copy does not match the bookings and payments " +
    "it was sent.",
  analytics_size: () =>
    "Trim the reporting copy's oldest rows, or move up a Supabase plan: it is near its 500 MB limit.",
  d1_size: (a: { readonly gigabytes: string; readonly percent: number; readonly limit: number }) =>
    `Trim the database (runbook, "D1 growing"): it holds ${a.gigabytes} GB, ${String(a.percent)}% of the ` +
    `${String(a.limit)} GB Cloudflare allows, and past that every write fails.`,
  r2_share: (a: { readonly gigabytes: string; readonly share: string; readonly free: number }) =>
    `Photos and referral cards use ${a.gigabytes} GB, ${a.share} their ${String(a.free)} GB of free storage; past ` +
    "it, uploads go on, on paid storage.",
  /** The call library's own item, the last good one left in use. */
  library_price: (a: { readonly part: string }) =>
    `Take the price out of “${a.part}” on the Words page: calls never say one, so they still go by what the library's ` +
    "Mane Man item said before.",
  library_not_made: () =>
    "Tell the developers: the call library's Mane Man item can't be made from the site. Calls still go by the last one.",
  /** An original its record says is kept. */
  library_file_missing: (a: { readonly item: string }) =>
    `Open “${a.item}” in the library and replace its file with the same one: its original is not where it was kept. ` +
    "Calls still use its text.",
  /** The same, of a file replaced since. */
  library_old_file_missing: (a: { readonly item: string }) =>
    `Tell the developers: an older file of “${a.item}” in the library is not where it was kept. Calls don't use it.`,
  /** The agent of a kind of call, whose calls go by the words approved before, or wait where there are none. */
  call_agent_not_updated: (a: {
    readonly kind: string;
    readonly why: "refused" | "too_long";
    readonly waits: boolean;
  }) =>
    (a.why === "too_long"
      ? `Shorten the library files of the kind of call “${a.kind}”: they are too long together. `
      : `Tell the developers: the call provider refused the new words of the kind of call “${a.kind}”. `) +
    (a.waits ? "Its calls wait until then." : "Its calls go by the words before."),
  call_agents_unreachable: () =>
    "Look at the call provider's status page (runbook, \"The agents\"): it hasn't answered for an hour. Calls " +
    "wait until it does, and it is tried again every 15 minutes.",
  call_agents_key: () =>
    'Set a new key for the call provider (runbook, "The agents"): it no longer takes ours. No call can be placed ' +
    "until then.",
  call_from_our_number: () =>
    'Look at how the main line is forwarded (runbook, "Calls made to us"): a call to the assistant showed a number of ' +
    "our own.",
  call_line: (a: { readonly why: "missing" | "taken" | "refused" }) =>
    'Look at the assistant\'s number in Settings, Calls, Call rules (runbook, "Calls made to us"): it is not answered. ' +
    {
      missing: "The call provider's account has no such number.",
      taken: "Another agent on the call provider's account answers it.",
      refused: "The call provider would not link it.",
    }[a.why],
  call_line_held: () =>
    'Unlink our agent at the call provider (runbook, "Calls made to us"): it still answers a number it should not.',
  calls_to_us_not_listed: () =>
    'Look at the call provider\'s status page (runbook, "Calls made to us"): for an hour we have not been able to go ' +
    "through its list of the calls made to us, so the newest calls are not on the console yet.",
  call_yes_not_kept: () =>
    'Call them (runbook, "Calls made to us"): they were told on a call that WhatsApp will confirm a visit, and we could not ' +
    "keep which. Look at whether it is booked, or moved, first.",
  call_lookup_address: () =>
    'Look at who sent our token (runbook, "Calls made to us"): a question about a call came with it from an ' +
    "address the call provider does not name, and was refused.",
  call_agent_found: (a: { readonly kind: string; readonly found: "edited" | "gone" | "twice" }) =>
    ({
      edited: `Ask who changed the kind of call “${a.kind}” at the call provider: it is being put back. Change it in Settings.`,
      gone: `Ask who deleted the kind of call “${a.kind}” at the call provider: it is being made again, and its calls wait.`,
      twice: `Nothing to do: the kind of call “${a.kind}” was at the call provider twice, and the one no call used was deleted.`,
    })[a.found],
  /** `score` is the average of those scored, and `broken` how many of those answered broke a rule. */
  call_week: (a: {
    readonly kind: string;
    readonly placed: number;
    readonly answered: number;
    readonly score: number | null;
    readonly broken: number;
  }) =>
    `Look at last week's calls of the kind “${a.kind}”: ${String(a.answered)} of ${String(a.placed)} answered, ` +
    `${a.score === null ? "none scored" : `average score ${String(a.score)}`}, ` +
    `${a.broken === 0 ? "no rule broken" : `a rule broken on ${String(a.broken)}`}.`,
  /** Asked again the next day, not sooner. */
  call_agent_look_refused: (a: { readonly kind: string }) =>
    `Tell the developers: the call provider refused the daily check of the kind of call “${a.kind}”, so what was ` +
    'changed there may still be in use (runbook, "The agents").',
  r2_growth: (a: { readonly gigabytes: string; readonly since: string }) =>
    `Find what is writing photos and referral cards (runbook, "R2 storage growing"): they grew by ${a.gigabytes} GB ` +
    `since ${a.since}, more than a day's work makes.`,
  photo_uploads: (a: { readonly who: string; readonly key: string }) =>
    `Find what is sending photographs (runbook, "R2 storage growing"): ${a.who} reached the day's limit of uploads, ` +
    `so further ones wait. ${a.key}.`,
} as const;
