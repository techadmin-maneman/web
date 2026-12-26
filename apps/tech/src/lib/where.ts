// Where the phone is, for the safety of the technician on a visit (docs/decisions/0248-safety.md): one reading, or none
// where the phone gives none within its time. Never a reason to hold anything back.

import { apiNow } from "@maneman/web-kit/clock";
import { POSITION_KEPT_HOURS } from "@rules/policy/safety.ts";
import type { Position } from "../api.ts";

/**
 * How a reading is taken: quick, from what the phone knows already or can tell at once, for an SOS that must go now;
 * or close, from the satellites, which takes longer.
 */
const READINGS: Readonly<Record<"quick" | "close", PositionOptions>> = {
  quick: { enableHighAccuracy: false, timeout: 3_000, maximumAge: 10 * 60_000 },
  close: { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
};

/** The least exact a reading the API takes may say it is, in metres; one less exact goes without saying. */
const LEAST_EXACT_M = 100_000;

/** The last reading the phone gave while `whose` was signed in. */
let last: Position | null = null;
let whose: string | null = null;

/** Whose the readings are from now on: another's before them is forgotten, one still being read included. */
export function readingsOf(technician: string): void {
  if (technician === whose) return;
  whose = technician;
  last = null;
}

/** A place, while it is no older than the API keeps one; null after. */
export const stillKept = (place: Position | null): Position | null =>
  place !== null && apiNow() - Date.parse(place.at) <= POSITION_KEPT_HOURS * 60 * 60_000 ? place : null;

/** The last place known of whoever is signed in, for an SOS whose own reading does not come. */
export const lastPlace = (): Position | null => stillKept(last);

/** One reading of where the phone is; null where it gives none in time, or none at all. */
export function readPosition(how: "quick" | "close" = "close"): Promise<Position | null> {
  const theirs = whose;
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      resolve(null);
      return;
    }
    if (how === "quick") {
      // The browser's own limit does not run while its question about the location waits to be answered.
      setTimeout(resolve, READINGS.quick.timeout, null);
      // A phone put away or locked soon runs nothing of ours: what waits for the reading goes now, without it.
      document.addEventListener(
        "visibilitychange",
        () => {
          resolve(null);
        },
        { once: true },
      );
    }
    navigator.geolocation.getCurrentPosition(
      (fix) => {
        // When the phone took the fix, which a quick reading may have kept a while, on the API's clock.
        const place = {
          lat: fix.coords.latitude,
          lng: fix.coords.longitude,
          accuracy_m: fix.coords.accuracy <= LEAST_EXACT_M ? fix.coords.accuracy : null,
          at: new Date(fix.timestamp + (apiNow() - Date.now())).toISOString(),
        };
        if (whose === theirs) last = place;
        resolve(place);
      },
      () => {
        resolve(null);
      },
      READINGS[how],
    );
  });
}
