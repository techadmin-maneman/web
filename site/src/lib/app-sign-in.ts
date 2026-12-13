// A visitor who has just booked, with a number the site proved, goes on into the client app signed in (ADR 0214). A
// number not proved is never signed in: whoever typed it may not hold it, so the booked screen's link to the app
// fills the number in and its code is still asked for. Where the booked page has questions to ask, it stays, and its
// link signs them in (docs/decisions/0395-the-questions-once-booked.md).

import { mobileDigits } from "@maneman/web-kit/mobile";
import { signInWithProof } from "./api.ts";
import { clientAppOrigin, signedInLink, signInLink } from "./app-link.ts";
import { ENVIRONMENT } from "./build.ts";
import { proofFor } from "./visitor.ts";

/** The sign-in on its way, which a tap meanwhile waits on rather than asking for another. */
let onItsWay: Promise<boolean> | null = null;

/**
 * Opens the app signed in for the number booked, as typed, where this tab proved it and the proof still holds, and says
 * whether it did; does nothing for a number it did not, or where the app is not on.
 */
export function goOnSignedIn(typedMobile: string): Promise<boolean> {
  onItsWay ??= signInAndGo(typedMobile).finally(() => {
    onItsWay = null;
  });
  return onItsWay;
}

async function signInAndGo(typedMobile: string): Promise<boolean> {
  const appOrigin = clientAppOrigin(ENVIRONMENT);
  const digits = mobileDigits(typedMobile);
  const proof = digits === null ? null : proofFor(digits);
  if (appOrigin === null || digits === null || proof === null) return false;
  const answer = await signInWithProof(proof, digits);
  if (answer.ok) window.location.assign(signedInLink(appOrigin, answer.body.challenge_id, answer.body.code));
  return answer.ok;
}

/** How long a tap on Open the app waits to be signed in, before the app's own sign-in opens instead. */
const SIGN_IN_WAIT_MS = 4_000;

/** Open the app, tapped: signed in where the proof still holds, else its sign-in with the number filled in. */
export async function openTheApp(appOrigin: string, typedMobile: string): Promise<void> {
  const waited = new Promise<boolean>((resolve) => {
    setTimeout(resolve, SIGN_IN_WAIT_MS, false);
  });
  const signedIn = await Promise.race([goOnSignedIn(typedMobile), waited]);
  if (!signedIn) window.location.assign(signInLink(appOrigin, typedMobile));
}
