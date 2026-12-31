// A write that may have been made though its answer says otherwise: none came, or it failed after the write. It is said
// to be unconfirmed, never to have failed.

import { dataChanged } from "@maneman/ui/useLoad";
import type { Failure } from "@maneman/web-kit/refusal";
import type { Answer } from "../api.ts";

const MAY_BE_IN: ReadonlySet<string> = new Set(["unconfirmed", "internal_error", "unknown"]);
export const mayBeIn = (code: string): boolean => MAY_BE_IN.has(code);

/** A failure as it is said where nothing told whether the write was made. */
export const asUnconfirmed = (failure: Failure): Failure =>
  mayBeIn(failure.code) ? { ...failure, code: "unconfirmed" } : failure;

type Added<Body> = { readonly ok: true; readonly body: Body } | ({ readonly ok: false } & Failure);

/** The answer to an add as its drawer says it; the list behind is read again once the drawer is left, to check in. */
export function heardOfAdd<Body>(answer: Added<Body>): Added<Body> {
  if (answer.ok || !mayBeIn(answer.code)) return answer;
  dataChanged();
  return { ok: false, ...asUnconfirmed(answer) };
}

/** An act's answer as its question says it (./ask.ts), and what heardOfAdd does of one that may have been done. */
export function heardOfAct<Body>(answer: Answer<Body>): Answer<Body> {
  if (answer.ok || !mayBeIn(answer.code)) return answer;
  dataChanged();
  return { ...answer, code: "unconfirmed" };
}

/** How long a drawer waits for the page behind it to be read again, once a write is answered. */
export const READ_WAITS_MS = 4000;

/** What that read found, or null where it has not come in that time: the page behind the drawer shows it once it does. */
export function inTime<Found>(read: Promise<Found>): Promise<Found | null> {
  let late: number | undefined;
  const limit = new Promise<null>((resolve) => {
    late = window.setTimeout(() => {
      resolve(null);
    }, READ_WAITS_MS);
  });
  return Promise.race([read, limit]).finally(() => {
    window.clearTimeout(late);
  });
}
