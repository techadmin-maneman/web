// Where the technician's SOS stands: one account for the whole app, not the screen it was raised on, which may be left
// while it is on its way (docs/decisions/0248-safety.md). It goes straight to the API and is never queued, as it must
// reach ops now or say it did not, within 20 seconds: three at most for a place, twelve for the request and four for the
// question after it. One not answered may still have reached ops, so the API is asked before it is said not to have
// gone; what the API holds is never called unsent. None waits on another: held again, it goes again at once, and ops
// see one. Those raised until one is answered are one alarm: once it is, nothing is said of the others. It is told to
// whoever raised it, over the sign-in too, and to nobody who signs in on the phone after them.

import { begin } from "@maneman/web-kit/mid-act";
import { useSyncExternalStore } from "react";
import { api } from "../api.ts";
import type { components } from "../api-schema.ts";
import { forgetUnsentSos, keepUnsentSos, keptUnsentSos } from "../store/unsent-sos.ts";
import { buzz } from "./haptics.ts";
import { apiDate } from "./when.ts";
import { readPosition } from "./where.ts";

/** Not raised; with ops since a time, and whether they said they are safe; or not gone, and when it was tried. */
type SosState =
  | { readonly state: "none" }
  | { readonly state: "sent"; readonly at: string; readonly safe: boolean }
  | { readonly state: "failed"; readonly at: string };

interface Account {
  readonly sos: SosState;
  /** One or more are on their way, and ops are not known to have any. */
  readonly sending: boolean;
  /** "I'm safe" did not reach ops. */
  readonly safeFailed: boolean;
  /** The visit whose screen it was raised on, to raise it again for. */
  readonly jobId: string | null;
  /** The technician who raised it. */
  readonly by: string | null;
  /** How many Safety sheets are drawn. */
  readonly sheets: number;
}

const NONE: SosState = { state: "none" };
const NOTHING: Account = { sos: NONE, sending: false, safeFailed: false, jobId: null, by: null, sheets: 0 };

let account = NOTHING;
const listeners = new Set<() => void>();

/** The SOS the API holds, for "I'm safe". */
let ownId: string | null = null;

/** The technician signed in; null at the sign-in. */
let who: string | null = null;

/** One need of help: every SOS raised for it, until ops have one. */
interface Alarm {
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

/** The alarm one raised now is of: the last one, until ops have it. */
function alarmOf(by: string | null): Alarm {
  const last = alarms.get(by);
  if (last?.answered === false) return last;
  const alarm: Alarm = { going: new Set(), answered: false, safe: false, felt: false };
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

function set(change: Partial<Account>): void {
  account = { ...account, ...change };
  const { sos, sending, sheets } = account;
  // Loaded again now, the page would lose one on its way, or what became of it before that is read.
  hold(sending || sos.state === "failed" || (sos.state === "sent" && sheets > 0));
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
const withOps = (): boolean => account.sos.state === "sent" && !account.sos.safe;

type OwnSos = components["schemas"]["TechnicianSos"];

/** What the API holds. One they said they are safe after is an earlier one, so one that did not go since is still said. */
function heard(own: OwnSos): void {
  ownId = own.id;
  if (own.safe && account.sos.state === "failed") return;
  const last = alarms.get(who);
  if (!own.safe) {
    forgetUnsentSos();
    if (last !== undefined) last.answered = true;
  }
  set({ sos: { state: "sent", at: own.sent_at, safe: own.safe }, sending: goingFrom(who) });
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
  // Handled by ops since: the sheet starts afresh.
  ownId = null;
  set({ safeFailed: false, sos: account.sos.state === "sent" ? NONE : account.sos });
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
  if (answer.ok && answer.body.sos !== null) heard(answer.body.sos);
  if (!withOps()) failed(at);
}

/** Ops have it: the buzz its hold has, and a closer reading of where the phone is once it has one, each once an alarm. */
async function reached(alarm: Alarm): Promise<void> {
  if (alarm.felt || ownId === null) return;
  alarm.felt = true;
  const id = ownId;
  buzz();
  const close = await readPosition("close");
  if (close !== null) await api.sosPosition(id, close);
}

/**
 * Whether ops were called again since "I'm safe", by one raised before it that reached them after: they have an SOS
 * open, whatever the sheet says.
 */
const calledAgain = (own: OwnSos): boolean =>
  !own.safe && account.sos.state === "sent" && account.sos.safe && own.sent_at > account.sos.at;

/**
 * Signed out while it went, and nobody in yet: one that failed is said over the sign-in, its mark kept for them as they
 * sign in again; one that went is said where the sheet stands open.
 */
function signedOutMeanwhile(sent: OwnSos | null, at: string, raised: Pick<Account, "jobId" | "by">): void {
  const sending = goingFrom(raised.by);
  if (sent === null) {
    failed(at, { sending, ...raised });
    return;
  }
  forgetUnsentSos();
  set({ sending, sos: account.sheets > 0 ? { state: "sent", at: sent.sent_at, safe: sent.safe } : NONE });
}

/**
 * Raises it, with the visit and a quick reading of where the phone is, whatever became of one before it: the API keeps
 * one open SOS a technician, however many reach it.
 */
export async function raiseSos(jobId: string | null): Promise<void> {
  const by = who;
  const alarm = alarmOf(by);
  raised += 1;
  const number = raised;
  alarm.going.add(number);
  const theirs = () => who === by;
  const at = apiDate().toISOString();
  turn += 1;
  if (by !== null) keepUnsentSos({ at, job_id: jobId, technician_id: by });
  set({ sending: true, safeFailed: false, jobId, by, sos: account.sos.state === "failed" ? NONE : account.sos });
  const where = await readPosition("quick");
  // One that reached ops after "I'm safe" would call them again.
  const answer = alarm.safe ? null : await api.sos(jobId, where);
  const own = answer?.ok === true ? answer.body : null;
  const first = own !== null && !alarm.answered;
  if (own !== null) alarm.answered = true;
  if (theirs() && own !== null && (first || calledAgain(own))) {
    // A read that set out while this one was on its way answers from before it.
    turn += 1;
    heard(own);
  }
  if (theirs() && !alarm.answered) await askAfter(at, alarm, theirs);
  alarm.going.delete(number);
  if (who === null && by !== null) {
    if (first || !alarm.answered) signedOutMeanwhile(own, at, { jobId, by });
    return;
  }
  if (!theirs()) return;
  set({ sending: goingFrom(by) });
  if (alarm.answered && !alarm.safe && withOps()) void reached(alarm);
}

let sayingSafe = false;

/** "I'm safe", told to ops. */
export async function saySafe(): Promise<void> {
  if (ownId === null || sayingSafe) return;
  sayingSafe = true;
  const by = who;
  const of = ownId;
  const last = alarms.get(by);
  if (last?.answered === true) last.safe = true;
  const answer = await api.sosSafe(of);
  sayingSafe = false;
  // Another raised since is not the one they were safe from.
  if (who !== by || ownId !== of || account.sending || account.sos.state !== "sent") return;
  if (answer.ok) turn += 1;
  set({ safeFailed: !answer.ok, sos: answer.ok ? { ...account.sos, safe: true } : account.sos });
}

/** One raised before the app was closed, or before they signed out, that is not known to have gone. */
async function askAfterUnsent(): Promise<void> {
  const unsent = keptUnsentSos();
  if (unsent === null || account.sending) return;
  const asked = turn;
  const answer = await api.ownSos();
  if (turn !== asked) return;
  if (answer.ok && answer.body.sos !== null) heard(answer.body.sos);
  if (!withOps()) set({ sos: { state: "failed", at: unsent.at }, jobId: unsent.job_id, by: who });
}

/** A technician is signed in, as the app opens or from the sign-in. What another raised is not theirs, and goes. */
export function signedInSos(technician: string): void {
  who = technician;
  if (keptUnsentSos()?.technician_id !== technician) forgetUnsentSos();
  if (account.by !== technician) {
    turn += 1;
    ownId = null;
    set({ ...NOTHING, by: technician, sending: goingFrom(technician), sheets: account.sheets });
  }
  void askAfterUnsent();
}

/** The sign-in is showing: one marked and never answered for, the app closed since, is said to whoever holds the phone. */
export function unsentAtSignIn(): void {
  const unsent = keptUnsentSos();
  if (unsent === null || account.sending || account.sos.state === "failed") return;
  set({ sos: { state: "failed", at: unsent.at }, jobId: unsent.job_id, by: unsent.technician_id });
}

/** The technician closed the sheet that says it did not go: they know. */
export function putAway(): void {
  if (account.sos.state !== "failed") return;
  // Another still on its way keeps the mark.
  if (!account.sending) forgetUnsentSos();
  set({ sos: NONE, jobId: null });
}

/** A visit's screen opened: one sent from an earlier screen is asked of the API again, as ops may have handled it. */
export function onNewScreen(): void {
  if (account.sheets === 0 && account.sos.state === "sent") set({ sos: NONE, safeFailed: false });
}

/** A Safety sheet drawn, until what it answers is called. */
export function sheetDrawn(): () => void {
  set({ sheets: account.sheets + 1 });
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
  const { sos, sending, jobId, by, sheets } = account;
  const unsent = sos.state === "failed" ? sos : NONE;
  set({ ...NOTHING, sheets, ...(unsent !== NONE || sending ? { sos: unsent, sending, jobId, by } : {}) });
}
