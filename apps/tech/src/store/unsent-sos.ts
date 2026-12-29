// The alarm the technician raised that is not known to have reached ops: marked before it goes, so an app closed or read
// again meanwhile still says so (../lib/sos.ts), and held again carries the same visit and the last place known. Once
// they have read that it did not go it is said no more, and stands. It goes once ops have the SOS, another technician
// signs in, or it was read longer ago than the API keeps a visit's place. Its own place is kept as long, and taken out
// of storage as the app is next opened after that. It holds the technician's id and no name, so it is kept as
// ./last-sync.ts is, over a sign-out too; storage a browser refuses leaves no mark.

import { apiNow } from "@maneman/web-kit/clock";
import { POSITION_KEPT_HOURS } from "@rules/policy/safety.ts";
import type { Position } from "../api.ts";
import { stillKept } from "../lib/where.ts";

const KEY = "mm-tech-unsent-sos";

export interface UnsentSos {
  /** The key ops are asked for it by; null where an older build marked it. */
  readonly key: string | null;
  /** When it was last tried, on the API's clock. */
  readonly at: string;
  /** The visit it was raised on, where there was one. */
  readonly job_id: string | null;
  /** Who raised it: nobody else is told of it. */
  readonly technician_id: string;
  /** The last place known of them. */
  readonly place: Position | null;
  /** They have read that it did not go. */
  readonly read: boolean;
}

export function keepUnsentSos(unsent: UnsentSos): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(unsent));
  } catch {
    // Not marked: it is said for as long as the app is open.
  }
}

export function forgetUnsentSos(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // A browser that refuses its storage kept no mark.
  }
}

function placeIn(kept: unknown): Position | null {
  const { lat, lng, accuracy_m, at } = (kept ?? {}) as Partial<Position>;
  if (typeof lat !== "number" || typeof lng !== "number" || typeof at !== "string") return null;
  return stillKept({ lat, lng, accuracy_m: typeof accuracy_m === "number" ? accuracy_m : null, at });
}

export function keptUnsentSos(): UnsentSos | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<UnsentSos> | null;
    if (typeof kept?.at !== "string" || Number.isNaN(Date.parse(kept.at))) return null;
    if (typeof kept.technician_id !== "string") return null;
    const read = kept.read === true;
    if (read && apiNow() - Date.parse(kept.at) > POSITION_KEPT_HOURS * 60 * 60_000) {
      forgetUnsentSos();
      return null;
    }
    const unsent = {
      key: typeof kept.key === "string" ? kept.key : null,
      at: kept.at,
      job_id: typeof kept.job_id === "string" ? kept.job_id : null,
      technician_id: kept.technician_id,
      place: placeIn(kept.place),
      read,
    };
    // Too old to be kept: gone from storage too.
    if (unsent.place === null && (kept.place ?? null) !== null) keepUnsentSos(unsent);
    return unsent;
  } catch {
    return null;
  }
}

/** The one that is still to be said. */
export function unreadSos(): UnsentSos | null {
  const kept = keptUnsentSos();
  return kept?.read === false ? kept : null;
}
