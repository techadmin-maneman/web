// Where the technician's SOS stands: one account for the whole app, not the screen it was raised on, which may be left
// while it is on its way (docs/decisions/0248-safety.md). It goes straight to the API and is never queued, as it must
// reach ops now or say it did not, within 20 seconds: three at most for a place, twelve for the request and four for the
// question after it. One not answered may still have reached ops, so the API is asked before it is said not to have
// gone; what the API holds is never called unsent. None waits on another: held again, it goes again at once, and ops
// see one. Those raised until one is answered are told as one: once it is, nothing is said of the others. It is told to
// whoever raised it, over the sign-in too, and to nobody who signs in on the phone after them.
//
// An alarm is one record, from its first hold until they say they are safe, ops have handled it, or one is raised on
// another visit: the visit, who, and the last place known, which every request of it carries. A sheet closed, a failure,
// a reload or a sign-out changes what is shown of it, and never the record.

import { begin } from "@maneman/web-kit/mid-act";
import { useSyncExternalStore } from "react";
import { api, type Position } from "../api.ts";
import type { components } from "../api-schema.ts";
import { forgetUnsentSos, keepUnsentSos, keptUnsentSos, unreadSos } from "../store/unsent-sos.ts";
import { buzz } from "./haptics.ts";
import { apiDate } from "./when.ts";
import { lastPlace, readingsOf, readPosition, stillKept } from "./where.ts";

/** What became of "I'm safe": not said, on its way to ops, not gone, or known to them. One value, so one thing is said. */
type Safe = "unsaid" | "going" | "failed" | "said";

/** Not raised; with ops since a time, and what became of "I'm safe"; or not gone, and when it was tried. */
type SosState =
  | { readonly state: "none" }
  | { readonly state: "sent"; readonly at: string; readonly safe: Safe }
  | { readonly state: "failed"; readonly at: string };

interface Account {
  readonly sos: SosState;
  /** One or more are on their way, and ops are not known to have any. */
  readonly sending: boolean;
  /** Ops have one that went with no sheet open to say so. */
  readonly untold: boolean;
  /** The alarm's visit, to raise it again for. */
  readonly jobId: string | null;
  /** The technician who raised it. */
  readonly by: string | null;
  /** How many Safety sheets are drawn. */
  readonly sheets: number;
}

const NONE: SosState = { state: "none" };
const NOTHING: Account = {
  sos: NONE,
  sending: false,
  untold: false,
  jobId: null,
  by: null,
  sheets: 0,
};

let account = NOTHING;
const listeners = new Set<() => void>();

/** The SOS the API holds, for "I'm safe". */
let ownId: string | null = null;

/** The technician signed in; null at the sign-in. */
let who: string | null = null;

/** Today's visits under way, as the phone knows them: more than one where an earlier was never closed. */
let underWay: readonly string[] = [];

export function nowOnVisits(jobIds: readonly string[]): void {
  underWay = jobIds;
}

/** One alarm, and what became of the requests held for it since ops last had one. */
interface Alarm {
  /** The visit it was raised on. */
  visit: string | null;
  /** The last place known of whoever raised it. */
  place: Position | null;
  /** They said they are safe and ops know, or ops have handled it. */
  over: boolean;
  /** The number of each on its way. */
  readonly going: Set<number>;
  /** Ops have one of them. */
  answered: boolean;
  /** They said they are safe after it. */
  safe: boolean;
  /** Felt in the hand, and a closer reading sent after it. */
  felt: boolean;
}

/** The last alarm each technician raised on this phone, whoever has signed in since. */
const alarms = new Map<string | null, Alarm>();

/** How many were ever raised: the number of the last. */
let raised = 0;

/** The later of two readings. */
const later = (one: Position | null, other: Position | null): Position | null =>
  one === null || (other !== null && other.at > one.at) ? other : one;

/** Where one is held: on a visit's own screen, or on the sheet that opens by itself to speak of an alarm, on any screen. */
export type HeldOn =
  { readonly on: "visit"; readonly jobId: string } | { readonly on: "alarm"; readonly jobId: string | null };

/**
 * The visit one held now names. A visit's own screen names its own, whatever the phone knows to be under way. Anywhere
 * else it is the alarm's, one that is over only while its visit is under way still, else the visit that is.
 */
function visitOf(by: string | null, heldOn: HeldOn): string | null {
  if (heldOn.on === "visit") return heldOn.jobId;
  const last = alarms.get(by);
  const visit = last?.visit ?? null;
  return visit !== null && (last?.over === false || underWay.includes(visit)) ? visit : (underWay[0] ?? null);
}

/** The alarm one held now is of: the last, unless it is over or was raised on another visit. */
function alarmOf(by: string | null, jobId: string | null): Alarm {
  const last = alarms.get(by);
  const same =
    last !== undefined && !last.over && (jobId === null || last.visit === null || last.visit === jobId) ? last : null;
  if (same?.answered === false) {
    same.visit ??= jobId;
    return same;
  }
  const alarm: Alarm = {
    visit: same?.visit ?? jobId,
    place: same?.place ?? null,
    over: false,
    going: new Set(),
    answered: false,
    safe: false,
    felt: false,
  };
  alarms.set(by, alarm);
  return alarm;
}

const goingFrom = (by: string | null): boolean => {
  const last = alarms.get(by);
  return last?.answered === false && last.going.size > 0;
};

/** Counts what changes where it stands, so a read that set out before never undoes it. */
let turn = 0;

/** Lets the page go again; null while none holds it. */
let letGo: (() => void) | null = null;

function hold(now: boolean): void {
  const before = letGo;
  // Taken afresh at each change, so one raised late in the last one's time has its own.
  letGo = now ? begin("sos") : null;
  before?.();
}

/** How many times ops are being asked, as somebody signs in, what became of one that is still to be said. */
let asking = 0;

function set(change: Partial<Account>): void {
  account = { ...account, ...change };
  const { sos, sending, sheets, untold } = account;
  // Loaded again now, the page would lose one on its way, or what became of it before that is read.
  hold(asking > 0 || sending || untold || sos.state === "failed" || (sos.state === "sent" && sheets > 0));
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useSos = (): Account => useSyncExternalStore(subscribe, () => account);

/** Whether ops have it and wait on the technician. */
const withOps = (): boolean => account.sos.state === "sent" && account.sos.safe !== "said";

type OwnSos = components["schemas"]["TechnicianSos"];

/** What the API holds, with what is known here of an "I'm safe" it does not have. */
function sentAs(own: OwnSos): SosState {
  const { sos } = account;
  const same = sos.state === "sent" && sos.at === own.sent_at && sos.safe !== "said";
  if (own.safe) return { state: "sent", at: own.sent_at, safe: "said" };
  return { state: "sent", at: own.sent_at, safe: same ? sos.safe : "unsaid" };
}

/**
 * What the API holds. One they said they are safe after is an earlier one, so one on its way or that did not go since is
 * still said. The first word that ops have an alarm is said, whichever answer brings it, as is one `told`: where no sheet
 * is open to say so, one opens.
 */
function heard(own: OwnSos, told = false): void {
  ownId = own.id;
  if (own.safe && (account.sos.state === "failed" || goingFrom(who))) return;
  // A read that set out before now answers from before it.
  turn += 1;
  const last = alarms.get(who);
  const news = told || last?.answered === false;
  if (!own.safe) {
    forgetUnsentSos();
    if (last !== undefined) last.answered = true;
  }
  if (last?.answered === true) last.over = own.safe;
  set({
    sos: sentAs(own),
    sending: goingFrom(who),
    untold: account.untold || (news && !own.safe && account.sheets === 0),
  });
}

/** Where it stands, asked of the API as the sheet opens, and as the signal comes back to one that did not go. */
export async function readSos(): Promise<void> {
  const asked = turn;
  const answer = await api.ownSos();
  if (!answer.ok || turn !== asked) return;
  if (answer.body.sos !== null) {
    heard(answer.body.sos);
    return;
  }
  handled();
}

/** Handled by ops since: the sheet starts afresh. */
function handled(): void {
  ownId = null;
  const last = alarms.get(who);
  if (last?.answered === true) last.over = true;
  set({ sos: account.sos.state === "sent" ? NONE : account.sos });
}

/** The app is in front again: one it was put away with, on its way or failed, is asked for at once. */
export async function backInFront(): Promise<void> {
  if (account.sending || account.sos.state === "failed") await readSos();
}

/** Says one did not go, with the buzz its hold has. */
function failed(at: string, change: Partial<Account> = {}): void {
  set({ ...change, sos: { state: "failed", at } });
  buzz();
}

/**
 * Asks the API whether it has one that was not answered, and says it did not go where it has not, or cannot say. Nothing
 * is said where another of its alarm was answered meanwhile.
 */
async function askAfter(at: string, alarm: Alarm, theirs: () => boolean): Promise<void> {
  const answer = await api.ownSos();
  if (!theirs() || alarm.answered) return;
  if (answer.ok && answer.body.sos !== null) heard(answer.body.sos, true);
  if (!withOps()) failed(at);
}

/** Ops have it: the buzz its hold has, and a closer reading of where the phone is once it has one, each once an alarm. */
async function reached(alarm: Alarm, theirs: () => boolean): Promise<void> {
  if (alarm.felt || ownId === null) return;
  alarm.felt = true;
  const id = ownId;
  buzz();
  const close = await readPosition("close");
  if (close === null || !theirs()) return;
  alarm.place = later(alarm.place, close);
  await api.sosPosition(id, close);
}

/**
 * Whether ops were called again after "I'm safe", by one raised before it that reached them after: they have an SOS open
 * since later than the one the sheet speaks of, whether or not that "I'm safe" has been answered.
 */
const calledAgain = (own: OwnSos): boolean => !own.safe && account.sos.state === "sent" && own.sent_at > account.sos.at;

/**
 * Signed out while it went, and nobody in yet: one that failed is said over the sign-in, its mark kept for them as they
 * sign in again; one that went is said there too.
 */
function signedOutMeanwhile(sent: OwnSos | null, at: string, raised: Pick<Account, "jobId" | "by">): void {
  const sending = goingFrom(raised.by);
  if (sent === null) {
    failed(at, { sending, ...raised });
    return;
  }
  forgetUnsentSos();
  set({
    ...raised,
    sending,
    sos: { state: "sent", at: sent.sent_at, safe: sent.safe ? "said" : "unsaid" },
    untold: !sent.safe && account.sheets === 0,
  });
}

/**
 * Raises it, with the alarm's visit and a quick reading of where the phone is, or the last place known, whatever became
 * of one before it: the API keeps one open SOS a technician, however many reach it. One before it that did not go, or
 * that they are safe after, is said no more.
 */
export async function raiseSos(heldOn: HeldOn): Promise<void> {
  const by = who;
  const alarm = alarmOf(by, visitOf(by, heldOn));
  const jobId = alarm.visit;
  raised += 1;
  const number = raised;
  alarm.going.add(number);
  const theirs = () => who === by;
  const at = apiDate().toISOString();
  turn += 1;
  if (by !== null) keepUnsentSos({ at, job_id: jobId, technician_id: by, place: stillKept(alarm.place), read: false });
  set({ sending: true, jobId, by, sos: withOps() ? account.sos : NONE });
  alarm.place = later(await readPosition("quick"), later(stillKept(alarm.place), theirs() ? lastPlace() : null));
  const marked = keptUnsentSos();
  if (marked !== null && marked.technician_id === by) keepUnsentSos({ ...marked, place: alarm.place });
  // One that reached ops after "I'm safe" would call them again; one sent once another is signed in would be theirs.
  const answer = alarm.safe || (who !== null && !theirs()) ? null : await api.sos(jobId, alarm.place);
  const own = answer?.ok === true ? answer.body : null;
  const first = own !== null && !alarm.answered;
  if (own !== null) alarm.answered = true;
  if (theirs() && own !== null && (first || calledAgain(own))) heard(own, true);
  if (theirs() && !alarm.answered) await askAfter(at, alarm, theirs);
  alarm.going.delete(number);
  if (who === null && by !== null) {
    if (first || !alarm.answered) signedOutMeanwhile(own, at, { jobId, by });
    return;
  }
  if (!theirs()) return;
  set({ sending: goingFrom(by) });
  if (alarm.answered && !alarm.safe && withOps()) void reached(alarm, theirs);
}

/**
 * "I'm safe", told to ops. One not answered may still have reached them, so the API is asked before it is said not to
 * have. Nothing is said where ops were called again meanwhile, or another SOS stands by then.
 */
export async function saySafe(): Promise<void> {
  const { sos } = account;
  if (ownId === null || sos.state !== "sent" || sos.safe === "going" || sos.safe === "said") return;
  const by = who;
  const last = alarms.get(by);
  if (last?.answered === true) last.safe = true;
  const became = (safe: Safe) => {
    set({ sos: { ...sos, safe } });
  };
  became("going");
  // Not once it is known by another answer, nor once ops were called again.
  const theirs = () =>
    who === by && account.sos.state === "sent" && account.sos.at === sos.at && account.sos.safe === "going";
  const answer = await api.sosSafe(ownId);
  const asked = answer.ok || !theirs() ? null : await api.ownSos();
  if (!theirs()) return;
  turn += 1;
  const landed = answer.ok || (asked?.ok === true && asked.body.sos?.safe === true);
  if (landed) {
    if (last !== undefined) last.over = true;
    became("said");
    return;
  }
  if (asked?.ok === true && asked.body.sos === null) {
    handled();
    return;
  }
  became("failed");
}

/** One raised before the app was closed, or before they signed out, that is not known to have gone. */
async function askAfterUnsent(): Promise<void> {
  const unsent = unreadSos();
  if (unsent === null || account.sending) return;
  const by = who;
  const answer = await api.ownSos();
  // Another signed in, it was held again, or it is known by now what became of it.
  if (who !== by || goingFrom(by) || unreadSos()?.at !== unsent.at) return;
  set({ jobId: unsent.job_id, by });
  if (answer.ok && answer.body.sos !== null) heard(answer.body.sos, true);
  if (!withOps()) set({ sos: { state: "failed", at: unsent.at } });
}

/** A technician is signed in, as the app opens or from the sign-in. What another raised is not theirs, and goes. */
export function signedInSos(technician: string): void {
  who = technician;
  readingsOf(technician);
  const kept = keptUnsentSos();
  if (kept?.technician_id !== technician) forgetUnsentSos();
  // The alarm as it stood before the app was closed.
  else if (!alarms.has(technician))
    alarms.set(technician, {
      visit: kept.job_id,
      place: kept.place,
      over: false,
      going: new Set(),
      answered: false,
      safe: false,
      felt: false,
    });
  const unsaid = unreadSos() !== null;
  if (unsaid) asking += 1;
  if (account.by !== technician) {
    underWay = [];
    turn += 1;
    ownId = null;
    set({ ...NOTHING, by: technician, sending: goingFrom(technician), sheets: account.sheets });
  }
  // Held from here, with nothing on the screen of it yet.
  if (unsaid) set({});
  // Sent as they signed out: "I'm safe" needs the SOS the API holds.
  const asked = account.sos.state === "sent" ? readSos() : askAfterUnsent();
  void asked.finally(() => {
    if (!unsaid) return;
    asking -= 1;
    set({});
  });
}

/** The sign-in is showing: one marked and never answered for, the app closed since, is said to whoever holds the phone. */
export function unsentAtSignIn(): void {
  const unsent = unreadSos();
  if (unsent === null || account.sending || account.sos.state === "failed") return;
  set({ sos: { state: "failed", at: unsent.at }, jobId: unsent.job_id, by: unsent.technician_id });
}

/** The technician closed the sheet that says it did not go: they know, and the alarm stands. */
export function putAway(): void {
  if (account.sos.state !== "failed") return;
  const unsent = keptUnsentSos();
  // Another still on its way is unread yet.
  if (unsent !== null && !account.sending) keepUnsentSos({ ...unsent, read: true });
  set({ sos: NONE });
}

/** A visit's screen opened: one sent from an earlier screen is asked of the API again, as ops may have handled it. */
export function onNewScreen(): void {
  if (account.sheets === 0 && account.sos.state === "sent" && !account.untold) set({ sos: NONE });
}

/** A Safety sheet drawn, until what it answers is called. */
export function sheetDrawn(): () => void {
  set({ sheets: account.sheets + 1, untold: false });
  return () => {
    set({ sheets: account.sheets - 1 });
  };
}

/**
 * The session has ended: one that did not go, or is on its way, stays said, over the sign-in, until its sheet is closed
 * or another technician signs in. Nothing else of it is.
 */
export function signedOutSos(): void {
  who = null;
  ownId = null;
  turn += 1;
  const { sos, sending, jobId, by, sheets, untold } = account;
  const unread = sos.state === "failed" || untold ? sos : NONE;
  set({ ...NOTHING, sheets, untold, ...(unread !== NONE || sending ? { sos: unread, sending, jobId, by } : {}) });
}
