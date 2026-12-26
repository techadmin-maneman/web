// Where the technician's SOS stands: one account for the whole app, not the screen it was raised on, which may be left
// while it is on its way (docs/decisions/0248-safety.md). It goes straight to the API and is never queued, as it must
// reach ops now or say it did not. One not answered may still have reached ops, so the API is asked before it is said
// not to have gone; what the API holds is never called unsent. It is told to whoever raised it, and to nobody who signs
// in on the phone after them.

import { during } from "@maneman/web-kit/mid-act";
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
  /** One is on its way. */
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

/** The last one raised, while it is on its way: by whom, whoever has signed in since. */
let going: { readonly by: string | null } | null = null;

/** Counts what changes where it stands, so a read that set out before never undoes it. */
let turn = 0;

function set(change: Partial<Account>): void {
  account = { ...account, ...change };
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
  if (!own.safe) forgetUnsentSos();
  set({ sos: { state: "sent", at: own.sent_at, safe: own.safe } });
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

/** Asks the API whether it has one that was not answered, and says it did not go where it has not, or cannot say. */
async function askAfter(at: string, theirs: () => boolean): Promise<void> {
  const answer = await api.ownSos();
  if (!theirs()) return;
  if (answer.ok && answer.body.sos !== null) heard(answer.body.sos);
  if (!withOps()) set({ sos: { state: "failed", at } });
}

/** A closer reading of where the phone is, once it has one, for the SOS raised; it raises nothing again. */
async function sendCloser(id: string): Promise<void> {
  const close = await readPosition("close");
  if (close !== null) await api.sosPosition(id, close);
}

/** Signed out while it went: one that failed is said over the sign-in, its mark kept for them as they sign in again. */
function signedOutMeanwhile(went: boolean, failed: SosState, raised: Pick<Account, "jobId" | "by">): void {
  if (went) forgetUnsentSos();
  else set({ sos: failed, ...raised });
}

/** Raises it, with the visit and a quick reading of where the phone is. One at a time, whichever screen asks. */
export function raiseSos(jobId: string | null): Promise<void> {
  return account.sending ? Promise.resolve() : during("sos", () => sendSos(jobId));
}

async function sendSos(jobId: string | null): Promise<void> {
  const by = who;
  const mine = { by };
  going = mine;
  const theirs = () => going === mine && who === by;
  const at = apiDate().toISOString();
  turn += 1;
  if (by !== null) keepUnsentSos({ at, job_id: jobId, technician_id: by });
  set({ sending: true, safeFailed: false, jobId, by, sos: account.sos.state === "failed" ? NONE : account.sos });
  const answer = await api.sos(jobId, await readPosition("quick"));
  if (theirs() && answer.ok) {
    // A read that set out while this one was on its way answers from before it.
    turn += 1;
    heard(answer.body);
  }
  if (theirs() && !answer.ok) await askAfter(at, theirs);
  if (going !== mine) return;
  going = null;
  if (who !== by) {
    if (who === null) signedOutMeanwhile(answer.ok, { state: "failed", at }, { jobId, by });
    return;
  }
  set({ sending: false });
  if (!withOps() || ownId === null) return;
  buzz();
  void sendCloser(ownId);
}

let sayingSafe = false;

/** "I'm safe", told to ops. */
export async function saySafe(): Promise<void> {
  if (ownId === null || sayingSafe) return;
  sayingSafe = true;
  const by = who;
  const of = ownId;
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
    set({ ...NOTHING, by: technician, sending: going?.by === technician, sheets: account.sheets });
  }
  void askAfterUnsent();
}

/** The technician closed the sheet that says it did not go: they know. */
export function putAway(): void {
  if (account.sos.state !== "failed") return;
  forgetUnsentSos();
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
 * The session has ended: one that did not go stays said, over the sign-in, until its sheet is closed or another
 * technician signs in. Nothing else of it is.
 */
export function signedOutSos(): void {
  who = null;
  ownId = null;
  turn += 1;
  const { sos, jobId, by, sheets } = account;
  set({ ...NOTHING, sheets, ...(sos.state === "failed" ? { sos, jobId, by } : {}) });
}
