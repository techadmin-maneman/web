// Where the technician's SOS stands: one account for the whole app, not the screen it was raised on, which may be left
// while it is on its way (docs/decisions/0248-safety.md). It goes straight to the API and is never queued, as it must
// reach ops now or say it did not. One not answered may still have reached ops, so the API is asked before it is said
// not to have gone; what the API holds is never called unsent.

import { useSyncExternalStore } from "react";
import { api } from "../api.ts";
import type { components } from "../api-schema.ts";
import { sameHands } from "../store/db.ts";
import { forgetUnsentSos, keepUnsentSos, keptUnsentSos } from "../store/unsent-sos.ts";
import { buzz } from "./haptics.ts";
import { apiDate } from "./when.ts";
import { readPosition } from "./where.ts";

/** Not raised; with ops since a time, and whether they said they are safe; or not gone, and when it was tried. */
export type SosState =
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
  /** How many Safety sheets are drawn. */
  readonly sheets: number;
}

const NONE: SosState = { state: "none" };
const NOTHING: Account = { sos: NONE, sending: false, safeFailed: false, jobId: null, sheets: 0 };

let account = NOTHING;
const listeners = new Set<() => void>();

/** The SOS the API holds, for "I'm safe". */
let ownId: string | null = null;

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
  if (theirs() && answer.ok && answer.body.sos !== null) heard(answer.body.sos);
  if (!withOps()) set({ sos: { state: "failed", at } });
}

/** A closer reading of where the phone is, once it has one, for the SOS raised; it raises nothing again. */
async function sendCloser(id: string): Promise<void> {
  const close = await readPosition("close");
  if (close !== null) await api.sosPosition(id, close);
}

/** Raises it, with the visit and a quick reading of where the phone is. One at a time, whichever screen asks. */
export async function raiseSos(jobId: string | null): Promise<void> {
  if (account.sending) return;
  const theirs = sameHands();
  const at = apiDate().toISOString();
  turn += 1;
  keepUnsentSos({ at, job_id: jobId });
  set({ sending: true, safeFailed: false, jobId, sos: account.sos.state === "failed" ? NONE : account.sos });
  const answer = await api.sos(jobId, await readPosition("quick"));
  if (!theirs()) {
    // Signed out while it went: said over the sign-in to whoever raised it, and not kept.
    if (!answer.ok) set({ sos: { state: "failed", at } });
    return;
  }
  // A read that set out while this one was on its way answers from before it.
  if (answer.ok) turn += 1;
  if (answer.ok) heard(answer.body);
  else await askAfter(at, theirs);
  if (theirs()) set({ sending: false });
  if (!withOps() || ownId === null) return;
  buzz();
  void sendCloser(ownId);
}

let sayingSafe = false;

/** "I'm safe", told to ops. */
export async function saySafe(): Promise<void> {
  if (ownId === null || sayingSafe) return;
  sayingSafe = true;
  const answer = await api.sosSafe(ownId);
  sayingSafe = false;
  if (account.sos.state !== "sent") return;
  if (answer.ok) turn += 1;
  set({ safeFailed: !answer.ok, sos: answer.ok ? { ...account.sos, safe: true } : account.sos });
}

/** As the app opens: one raised before it was closed that is not known to have gone. */
export async function askAfterUnsent(): Promise<void> {
  const unsent = keptUnsentSos();
  if (unsent === null || account.sending || account.sos.state === "failed") return;
  const theirs = sameHands();
  const asked = turn;
  const answer = await api.ownSos();
  if (!theirs() || turn !== asked) return;
  if (answer.ok && answer.body.sos !== null) heard(answer.body.sos);
  if (!withOps()) set({ sos: { state: "failed", at: unsent.at }, jobId: unsent.job_id });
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

/** The session has ended: nothing of it is the next technician's. */
export function forgetSos(): void {
  forgetUnsentSos();
  ownId = null;
  turn += 1;
  set({ ...NOTHING, sheets: account.sheets });
}
