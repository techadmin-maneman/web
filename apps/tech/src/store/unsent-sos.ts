// The SOS the technician raised that is not known to have reached ops: marked before it goes, so an app closed or read
// again meanwhile still says so (../lib/sos.ts), and gone once ops have it, the technician puts it away or another signs
// in. It holds the technician's id and no name, so it is kept as ./last-sync.ts is, over a sign-out too; storage a
// browser refuses leaves no mark.

const KEY = "mm-tech-unsent-sos";

export interface UnsentSos {
  /** When it was raised, on the API's clock. */
  readonly at: string;
  /** The visit whose screen it was raised on, where there was one. */
  readonly job_id: string | null;
  /** Who raised it: nobody else is told of it. */
  readonly technician_id: string;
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

export function keptUnsentSos(): UnsentSos | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<UnsentSos> | null;
    if (typeof kept?.at !== "string" || Number.isNaN(Date.parse(kept.at))) return null;
    if (typeof kept.technician_id !== "string") return null;
    return {
      at: kept.at,
      job_id: typeof kept.job_id === "string" ? kept.job_id : null,
      technician_id: kept.technician_id,
    };
  } catch {
    return null;
  }
}
