// Where the technician's SOS stands: one account for the whole app, not the screen it was raised on, which may be left
// while it is on its way (docs/decisions/0248-safety.md). It goes straight to the API and is never queued, as it must
// reach ops now or say it did not, within 20 seconds: three at most for a place, twelve for the request and four for the
// question after it. One not answered may still have reached ops, so the API is asked before it is said not to have
// gone; what the API holds is never called unsent. None waits on another: held again, it goes again at once, and ops
// see one. It is told to whoever raised it, over the sign-in too, and to nobody who signs in on the phone after them.
//
// Each hold has a key, which the API keeps, and a number. All up to the last that ops are known to have, or that "I'm
// safe" was said after, are settled, and nothing is said of their failure; one lost after that is said, and asked for by
// its key until it is known. "I'm safe" names them all, so one that comes late calls nobody again.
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
  | {
      readonly state: "sent";
      readonly id: string;
      readonly at: string;
      readonly safe: Safe;
      /** The keys of the holds it stands for. */
      readonly holds: readonly string[];
    }
  | { readonly state: "failed"; readonly at: string };

interface Account {
  readonly sos: SosState;
  /** One or more are on their way, and ops are not known to have any. */
  readonly sending: boolean;
  /** Ops have one that went with no sheet open to say so. */
  readonly untold: boolean;
  /** They signed in again, and where the alarm they raised before stands is not known yet. */
  readonly unasked: boolean;
  /** The alarm's visit, to raise it again for. */
  readonly jobId: string | null;
  /** The technician who raised it. */
  readonly by: string | null;
  /** The visit whose shield opened the sheet, until it is closed: kept here, so no page that changes beneath takes it. */
  readonly shield: string | null;
  /** How many Safety sheets are drawn. */
  readonly sheets: number;
}

const NONE: SosState = { state: "none" };
const NOTHING: Account = {
  sos: NONE,
  sending: false,
  untold: false,
  unasked: false,
  jobId: null,
  by: null,
  shield: null,
  sheets: 0,
};

let account = NOTHING;
const listeners = new Set<() => void>();

/** The technician signed in; null at the sign-in. */
let who: string | null = null;

/** Today's visits under way, as the phone knows them: more than one where an earlier was never closed. */
let underWay: readonly string[] = [];

export function nowOnVisits(jobIds: readonly string[]): void {
  underWay = jobIds;
}

/** One alarm, as every request of it carries it. */
interface Alarm {
  /** The visit it was raised on. */
  visit: string | null;
  /** The last place known of whoever raised it. */
  place: Position | null;
  /** They said they are safe and ops know, or ops have handled it. */
  over: boolean;
  /** Felt in the hand, and a closer reading sent after it. */
  felt: boolean;
}

/** One hold of the SOS. */
interface Hold {
  /** Null for one an older build marked. */
  readonly key: string | null;
  readonly number: number;
  /** When it was held, on the API's clock. */
  readonly at: string;
  isGoing: boolean;
  /** They have read that it did not go. */
  isRead: boolean;
}

/** What is known of one technician's, whoever has signed in since. */
interface Theirs {
  alarm: Alarm | null;
  /** The newest, the oldest first. */
  holds: Hold[];
  /** The number of the last that is settled. */
  settledTo: number;
  /** The number of the last hold they said they are safe after. */
  safeTo: number;
  /** When the last SOS said to be with ops was raised, and the last known to be over: said safe, or handled. */
  openAt: string;
  overAt: string;
}

const all = new Map<string | null, Theirs>();

function theirsOf(by: string | null): Theirs {
  const theirs = all.get(by) ?? { alarm: null, holds: [], settledTo: 0, safeTo: 0, openAt: "", overAt: "" };
  all.set(by, theirs);
  return theirs;
}

/** How many holds "I'm safe" names, as many as the API keeps on an SOS. */
const HOLDS_KEPT = 50;

/** How many were ever held: the number of the last. */
let held = 0;

function newHold(theirs: Theirs, one: Omit<Hold, "number">): Hold {
  held += 1;
  const hold = { ...one, number: held };
  theirs.holds = [...theirs.holds, hold].slice(-HOLDS_KEPT);
  return hold;
}

const isSettled = (theirs: Theirs, hold: Hold | undefined): boolean =>
  hold === undefined || hold.number <= theirs.settledTo;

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
  const last = theirsOf(by).alarm;
  const visit = last?.visit ?? null;
  return visit !== null && (last?.over === false || underWay.includes(visit)) ? visit : (underWay[0] ?? null);
}

/** The alarm one held now is of: the last, unless it is over or was raised on another visit; felt again once settled. */
function alarmOf(theirs: Theirs, jobId: string | null): Alarm {
  const last = theirs.alarm;
  const same =
    last !== null && !last.over && (jobId === null || last.visit === null || last.visit === jobId) ? last : null;
  if (same !== null && !isSettled(theirs, theirs.holds.at(-1))) {
    same.visit ??= jobId;
    return same;
  }
  theirs.alarm = { visit: same?.visit ?? jobId, place: same?.place ?? null, over: false, felt: false };
  return theirs.alarm;
}

/** Counts what is heard of where it stands: a request notes it as it leaves, so its answer is known to be late. */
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

function set(change: Partial<Omit<Account, "sending">>): void {
  const now = { ...account, ...change };
  const theirs = theirsOf(now.by);
  const isOpen = now.sos.state === "sent" && now.sos.safe !== "said";
  account = { ...now, sending: !isOpen && theirs.holds.some((hold) => hold.isGoing && !isSettled(theirs, hold)) };
  // Loaded again now, the page would lose one on its way, or what became of it before that is read.
  hold(asking > 0 || account.unasked || isSaid());
  for (const listener of listeners) listener();
}

/** Whether something of theirs is on the screen, or about to be: one on its way, not gone, or sent and being said. */
const isSaid = ({ sos, sending, sheets, untold } = account): boolean =>
  sending || untold || sos.state === "failed" || (sos.state === "sent" && sheets > 0);

/** Signed out, with another's said: what is heard of this one's is noted, and asked for as they sign in again. */
const givesWay = (by: string | null): boolean => who === null && account.by !== by && isSaid();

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

/** One hold is known to be with ops, or behind them: so is every one before it, and none is marked unsent any more. */
function settle(by: string | null, hold: Hold | undefined): void {
  const theirs = theirsOf(by);
  theirs.settledTo = Math.max(theirs.settledTo, hold?.number ?? 0);
  if (isSettled(theirs, theirs.holds.at(-1)) && keptUnsentSos()?.technician_id === by) forgetUnsentSos();
}

/** Every SOS up to then is over: a late answer that ops have one of them open is not said. One since keeps its alarm. */
function isOver(theirs: Theirs, at: string): void {
  if (at > theirs.overAt) theirs.overAt = at;
  if (theirs.alarm !== null && theirs.overAt >= theirs.openAt && isSettled(theirs, theirs.holds.at(-1)))
    theirs.alarm.over = true;
}

/** Nothing of ops' stands now: the sheet starts afresh, but for one lost that is still to be said. */
function afresh(theirs: Theirs): void {
  set({ sos: account.sos.state === "failed" && lostOf(theirs) !== undefined ? account.sos : NONE });
}

/**
 * What the API holds, null for nothing, asked with `hold` or answering it when `turn` was `asked`. It settles that hold,
 * but for one that is over and was not found by its key, as an older API does not say, or one found open that is known by
 * now to be over: held after "I'm safe", it may be in need again and with nobody. One ops have open is said unless a
 * later is known, and a sheet opens to say so where it is news. Any other answer means that none was open: none known by
 * then is, or, where more was heard since it was asked, none up to the one it names. One said not to have gone stays said
 * after a late answer that ops had it, until what stands now is known (`askNow`).
 */
function heard(by: string | null, asked: number, own: OwnSos | null, hold: Hold | undefined): void {
  const theirs = theirsOf(by);
  const { sos } = account;
  const wasSettled = isSettled(theirs, hold);
  // An older API's answer has neither of the two.
  const { sent_at: at = "", safe: isSafe = false, handled, holds } = (own ?? {}) as Partial<OwnSos>;
  const isOpen = own !== null && !isSafe && handled !== true;
  const { openAt, overAt } = theirs;
  if (isOpen ? at > overAt : handled !== undefined && hold?.key !== null) settle(by, hold);
  if (!isOpen) isOver(theirs, turn === asked && openAt > at ? openAt : at);
  const isLate = isOpen ? at < openAt || at <= overAt : turn !== asked && (at < openAt || at < overAt);
  if (isLate) return;
  if (isOpen) theirs.openAt = at;
  if (givesWay(by)) return;
  turn += 1;
  // One they said they are safe after is said, but not over one held since that is not known of.
  if (own === null || handled === true || (isSafe && !isSettled(theirs, theirs.holds.at(-1)))) {
    afresh(theirs);
    return;
  }
  const isSame = sos.state === "sent" && sos.at === at && sos.safe !== "said";
  const isNews = isOpen && (!wasSettled || (overAt !== "" && at > openAt));
  const known = isSame ? sos.safe : "unsaid";
  const safe = isSafe ? "said" : known;
  set({
    ...(who === null ? { by, jobId: theirs.alarm?.visit ?? null } : {}),
    sos: { state: "sent", id: own.id, at, safe, holds: holds ?? [] },
    untold: account.untold || (isNews && account.sheets === 0),
  });
  const lost = lostOf(theirs);
  if (isOpen && lost !== undefined) void askAfter(by, lost);
}

/** The last lost that is still to be said. */
const lostOf = (theirs: Theirs): Hold | undefined =>
  theirs.holds.findLast((hold) => !hold.isGoing && !hold.isRead && !isSettled(theirs, hold));

/**
 * Where it stands, asked of the API as the sheet opens, as the signal comes back to one that did not go, and as they sign
 * in again: one ops have open then is said, though they may have been told of it before.
 */
export async function readSos(): Promise<void> {
  const asked = turn;
  const by = who;
  const hold = theirsOf(by).holds.at(-1);
  const answer = await api.ownSos(hold?.key ?? null);
  // Whoever asked may have signed out meanwhile.
  if (!answer.ok || who !== by) return;
  heard(by, asked, answer.body.sos, hold);
  if (account.unasked) set({ unasked: false, untold: account.untold || (withOps() && account.sheets === 0) });
}

/** Whether one is said not to have gone, though ops had every hold: what stands now is not known. */
const isBehind = (): boolean => who !== null && account.sos.state === "failed" && lostOf(theirsOf(who)) === undefined;

/** After an answer that was late: asked once here, and by `askAgain` until it is answered. */
function askNow(): void {
  if (isBehind()) void readSos();
}

/** Asks again what is not known: of one said not to have gone, or of an "I'm safe" that is. */
export async function askAgain(): Promise<void> {
  if (who === null) return;
  const lost = lostOf(theirsOf(who));
  if (account.sos.state === "failed" && lost !== undefined) await askAfter(who, lost);
  else if (isUnknown(account)) await readSos();
}

/** Whether something said, or to be said, is not known, and is asked again while it is. */
export const isUnknown = ({ sos, unasked }: Account): boolean =>
  unasked || sos.state === "failed" || (sos.state === "sent" && sos.safe === "failed");

/** The app is in front again: one it was put away with, on its way or failed, is asked for at once. */
export async function backInFront(): Promise<void> {
  if (account.sending) await readSos();
  else await askAgain();
}

/**
 * Asks the API whether it has one that was not answered, by its key, and says it did not go where it has not, or cannot
 * say, with the buzz its hold has.
 */
async function askAfter(by: string | null, hold: Hold): Promise<void> {
  const theirs = theirsOf(by);
  const asked = turn;
  const answer = who === by && by !== null ? await api.ownSos(hold.key) : null;
  hold.isGoing = false;
  if (who !== by && who !== null) return;
  if (answer?.ok === true) heard(by, asked, answer.body.sos, hold);
  askNow();
  if (isSettled(theirs, hold) || hold.isRead || givesWay(by)) return;
  if (account.sos.state === "failed" && account.sos.at >= hold.at) return;
  set({
    ...(who === null ? { by, jobId: theirs.alarm?.visit ?? null } : {}),
    sos: { state: "failed", at: hold.at },
  });
  buzz();
}

/** Ops have it: the buzz its hold has, and a closer reading of where the phone is once it has one, each once an alarm. */
async function reached(alarm: Alarm, theirs: () => boolean): Promise<void> {
  if (alarm.felt || account.sos.state !== "sent") return;
  alarm.felt = true;
  const { id } = account.sos;
  buzz();
  const close = await readPosition("close");
  if (close === null || !theirs()) return;
  alarm.place = later(alarm.place, close);
  await api.sosPosition(id, close);
}

/**
 * Raises it, with the alarm's visit and a quick reading of where the phone is, or the last place known, whatever became
 * of one before it: the API keeps one open SOS a technician, however many reach it. One before it that did not go, or
 * that they are safe after, is said no more.
 */
export async function raiseSos(heldOn: HeldOn): Promise<void> {
  const by = who;
  const theirs = theirsOf(by);
  const alarm = alarmOf(theirs, visitOf(by, heldOn));
  const jobId = alarm.visit;
  const isTheirs = () => who === by;
  const at = apiDate().toISOString();
  const key = crypto.randomUUID();
  const hold = newHold(theirs, { key, at, isGoing: true, isRead: false });
  turn += 1;
  const mark = { key, at, job_id: jobId, read: false };
  if (by !== null) keepUnsentSos({ ...mark, technician_id: by, place: stillKept(alarm.place) });
  set({ jobId, by, sos: withOps() ? account.sos : NONE });
  alarm.place = later(await readPosition("quick"), later(stillKept(alarm.place), isTheirs() ? lastPlace() : null));
  const marked = keptUnsentSos();
  if (marked !== null && marked.technician_id === by) keepUnsentSos({ ...marked, place: alarm.place });
  // One that reached ops after "I'm safe" would call them again; one sent once another is signed in would be theirs.
  const mayGo = hold.number > theirs.safeTo && (who === null || isTheirs());
  const asked = turn;
  const answer = mayGo ? await api.sos(key, jobId, alarm.place) : null;
  hold.isGoing = false;
  if (who !== null && !isTheirs()) {
    if (answer?.ok === true) settle(by, hold);
    return;
  }
  if (answer?.ok === true) {
    heard(by, asked, answer.body, hold);
    askNow();
  } else if (!isSettled(theirs, hold)) {
    // On its way still, as far as anybody can tell, until the question after it is answered.
    hold.isGoing = true;
    await askAfter(by, hold);
  }
  set({});
  if (!isTheirs()) return;
  if (withOps() && isSettled(theirs, hold) && hold.number > theirs.safeTo) void reached(alarm, isTheirs);
}

/**
 * "I'm safe", told to ops. One not answered may still have reached them, so the API is asked before it is said not to
 * have. Nothing is said where ops were called again meanwhile, or another SOS stands by then.
 */
export async function saySafe(): Promise<void> {
  const { sos } = account;
  if (who === null || sos.state !== "sent" || sos.safe === "going" || sos.safe === "said") return;
  const by = who;
  const theirs = theirsOf(by);
  const last = theirs.holds.at(-1);
  theirs.safeTo = last?.number ?? 0;
  settle(by, last);
  const keys = theirs.holds.flatMap(({ key }) => key ?? []);
  const became = (safe: Safe) => {
    if (account.sos.state === "sent") set({ sos: { ...account.sos, safe } });
  };
  became("going");
  // Not once it is known by another answer, nor once ops were called again.
  const isOurs = () =>
    who === by && account.sos.state === "sent" && account.sos.at === sos.at && account.sos.safe === "going";
  const answer = await api.sosSafe(sos.id, { sent_at: sos.at, holds: [...new Set([...sos.holds, ...keys])] });
  if (answer.ok) {
    turn += 1;
    isOver(theirs, sos.at);
    if (isOurs()) became("said");
    return;
  }
  if (isOurs()) await readSos();
  if (isOurs()) became("failed");
}

/** One raised before the app was closed, or before they signed out, that is not known to have gone. */
async function askAfterUnsent(): Promise<void> {
  const by = who;
  const theirs = theirsOf(by);
  const lost = lostOf(theirs);
  if (lost === undefined || account.sending) return;
  set({ jobId: theirs.alarm?.visit ?? null, by });
  await askAfter(by, lost);
}

/** A technician is signed in, as the app opens or from the sign-in. What another raised is not theirs, and goes. */
export function signedInSos(technician: string): void {
  who = technician;
  readingsOf(technician);
  const theirs = theirsOf(technician);
  const kept = keptUnsentSos();
  if (kept?.technician_id !== technician) forgetUnsentSos();
  // The alarm as it stood before the app was closed.
  else if (theirs.alarm === null) {
    theirs.alarm = { visit: kept.job_id, place: kept.place, over: false, felt: false };
    newHold(theirs, { key: kept.key, at: kept.at, isGoing: false, isRead: kept.read });
  }
  const { alarm, holds } = theirs;
  const isStanding = alarm?.over === false && lostOf(theirs) === undefined && !holds.some(({ isGoing }) => isGoing);
  const unsaid = unreadSos() !== null;
  if (unsaid) asking += 1;
  if (account.by !== technician) {
    underWay = [];
    turn += 1;
    set({ ...NOTHING, by: technician, sheets: account.sheets });
  }
  // Held from here, with nothing on the screen of it yet.
  if (unsaid || isStanding) set({ unasked: isStanding });
  // Sent as they signed out: "I'm safe" needs the SOS the API holds.
  const asked = account.sos.state === "sent" || isStanding ? readSos() : askAfterUnsent();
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
  for (const hold of theirsOf(account.by).holds) hold.isRead ||= !hold.isGoing;
  set({ sos: NONE });
}

/** A visit's screen opened: one sent from an earlier screen is asked of the API again, as ops may have handled it. */
export function onNewScreen(): void {
  if (account.sheets === 0 && account.sos.state === "sent" && !account.untold) set({ sos: NONE });
}

/** A visit's shield is pressed: its sheet opens, and where the SOS stands is read again. */
export function openSafety(jobId: string): void {
  set({ shield: jobId });
  void readSos();
}

export function closeSafety(): void {
  set({ shield: null });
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
  turn += 1;
  const { sos, sending, jobId, by, sheets, untold } = account;
  const unread = sos.state === "failed" || untold ? sos : NONE;
  set({ ...NOTHING, sheets, untold, ...(unread !== NONE || sending ? { sos: unread, jobId, by } : {}) });
}
