// How the phone's database reaches each version, one step at a time (./db.ts). A phone opens it at whatever version
// it last had and runs every step it missed, in order, and none twice. A new step goes at the end, and an old one is
// never edited: some phone somewhere has not run it yet. A record an earlier build kept is put into today's shape
// here, once, and never as it is read.

import type { Job, JobState, JobSummary, Me } from "../api.ts";
import type { KeptArrival, KeptClosure, KeptDay, KeptStart } from "./records.ts";
import type { Queued } from "./replay.ts";

/** The outbox's index by job, kind and state. */
export const STEP_INDEX = "step";

/**
 * The shape of every record written now, stamped on it as `v`, so a step that changes a record's shape can tell the
 * records it must move from the ones already moved. A record from before the stamp has none, and is version 1.
 */
export const RECORD_VERSION = 2;

/** What the jobs store held before version 3, told apart by its kind. */
type JobsRecord =
  | { readonly id: string; readonly kind: "day"; readonly date: string; readonly jobs: readonly OldRow[] }
  | { readonly id: string; readonly kind: "job"; readonly job: OldCard }
  | { readonly id: string; readonly kind: "arrival"; readonly job_id: string; readonly arrival: KeptArrival["arrival"] }
  | { readonly id: string; readonly kind: "closed"; readonly job_id: string; readonly at: number }
  | { readonly id: string; readonly kind: "start_at_check_in"; readonly job_id: string; readonly starts_at: string };

/** A row of a day's list as an earlier build may have kept it: before the list said where each job stood, or for how long. */
type OldRow = Omit<JobSummary, "progress" | "minutes"> & {
  readonly progress?: JobState;
  readonly minutes?: JobSummary["minutes"];
};

const NOTHING_LANDED: JobState = { started_at: null, outcome: null };

/** The arrival window booking first promised, for a job kept before jobs carried their own. */
const KEPT_ARRIVAL_MINUTES = 30;

const rowNow = (row: OldRow): JobSummary => ({
  ...row,
  progress: row.progress ?? NOTHING_LANDED,
  minutes: row.minutes ?? null,
});

/**
 * A card as an earlier build may have kept it: before the job sheet and the consumables were set in the console
 * (docs/decisions/0087-consumables-and-stock.md) its partial reasons were ids alone and it carried no consumables;
 * before the hair profile, a one visit's discount code, a one visit's choice, the visit's length and the check-in
 * radius were on the card, it carried none of them (docs/decisions/0106-a-clients-hair-profile.md); nor, before
 * them, the reasons a client may not go ahead after a consultation (docs/decisions/0149-lost-reasons.md).
 */
type OldCard = Omit<
  Job,
  | "partial_reasons"
  | "consumables"
  | "profile"
  | "discount_code"
  | "checklist_if_declined"
  | "client_choice"
  | "minutes"
  | "checkin_radius_m"
  | "lost_reasons"
> & {
  readonly partial_reasons: readonly (Job["partial_reasons"][number] | string)[];
  readonly consumables?: Job["consumables"];
  readonly profile?: Job["profile"];
  readonly discount_code?: Job["discount_code"];
  readonly checklist_if_declined?: Job["checklist_if_declined"];
  readonly client_choice?: Job["client_choice"];
  readonly minutes?: Job["minutes"];
  readonly checkin_radius_m?: Job["checkin_radius_m"];
  readonly lost_reasons?: Job["lost_reasons"];
};

/** "piece_not_ready" as "Piece not ready". */
const worded = (id: string): string => {
  const words = id.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * A card in today's shape, so a job opened with no signal after an update still closes: each reason worded from its
 * id, the consumables step with nothing to start from, the whole checklist run, and no profile, code, choice, length,
 * radius or lost reasons said.
 */
const cardNow = (card: OldCard): Job => ({
  ...card,
  partial_reasons: card.partial_reasons.map((reason) =>
    typeof reason === "string" ? { id: reason, label: worded(reason) } : reason,
  ),
  consumables: card.consumables ?? [],
  profile: card.profile ?? null,
  discount_code: card.discount_code ?? null,
  checklist_if_declined: card.checklist_if_declined ?? card.checklist,
  client_choice: card.client_choice ?? null,
  minutes: card.minutes ?? null,
  checkin_radius_m: card.checkin_radius_m ?? null,
  lost_reasons: card.lost_reasons ?? [],
});

/** Where one of the jobs store's records goes from version 3, in today's shape. */
function moved(record: JobsRecord): [string, KeptDay | Job | KeptArrival | KeptClosure | KeptStart] {
  switch (record.kind) {
    case "day":
      return ["days", { date: record.date, jobs: record.jobs.map(rowNow) }];
    case "job":
      return ["cards", cardNow(record.job)];
    case "arrival":
      return ["arrivals", { job_id: record.job_id, arrival: record.arrival }];
    case "closed":
      return ["closures", { job_id: record.job_id, at: record.at }];
    case "start_at_check_in":
      return ["starts", { job_id: record.job_id, starts_at: record.starts_at }];
  }
}

/** Each of the head's measurements in centimetres, by its twin in inches. */
const TWIN_IN_INCHES: ReadonlyMap<string, string> = new Map([
  ["head_circumference_cm", "head_circumference_in"],
  ["front_to_nape_cm", "front_to_nape_in"],
  ["ear_to_ear_cm", "ear_to_ear_in"],
  ["temple_to_temple_cm", "temple_to_temple_in"],
]);

/** Centimetres in inches, to one decimal. */
const inchesOf = (cm: number): number => Math.round((cm / 2.54) * 10) / 10;

/** One of the head's figures an earlier build kept in centimetres, in inches: a number, or a figure as typed. */
const figureInInches = (figure: unknown): unknown => {
  if (typeof figure === "number") return inchesOf(figure);
  if (typeof figure !== "string" || figure.trim() === "" || Number.isNaN(Number(figure))) return figure;
  return String(inchesOf(Number(figure)));
};

/**
 * What an earlier build kept with the head in centimetres, a fit spec or a form's figures, with it in inches, to one
 * decimal. A figure it kept in inches as well, from a card the API gave in both, stays as the API gave it.
 */
function headInInches(kept: object): object {
  const fields = Object.keys(kept);
  return Object.fromEntries(
    Object.entries(kept).flatMap(([field, figure]) => {
      const inches = TWIN_IN_INCHES.get(field);
      if (inches === undefined) return [[field, figure]];
      return fields.includes(inches) ? [] : [[inches, figureInInches(figure)]];
    }),
  );
}

type Change = (value: unknown) => object | null;

/** The changes each store's records take in one upgrade, in the order its steps asked for them. */
const CHANGES = new WeakMap<IDBTransaction, Map<string, Change[]>>();

/**
 * Each record of a store in turn, read again by its key once the cursor reaches it, so the read comes after whatever an
 * earlier step queued for it; written back as `change` gives it, or left where `change` gives null. Every step of one
 * upgrade that changes the same store goes in the one pass, each change taking the record as the one before left it:
 * two passes would each read a record before the other wrote it, and the second would write the first's change away.
 */
function eachAgain(store: IDBObjectStore, change: Change): void {
  const byStore = CHANGES.get(store.transaction) ?? new Map<string, Change[]>();
  CHANGES.set(store.transaction, byStore);
  const asked = byStore.get(store.name);
  if (asked !== undefined) {
    asked.push(change);
    return;
  }
  const changes = [change];
  byStore.set(store.name, changes);
  const cursor = store.openCursor();
  cursor.onsuccess = () => {
    const at = cursor.result;
    if (at === null) return;
    const again = store.get(at.primaryKey);
    again.onsuccess = () => {
      let record: unknown = again.result;
      let changed = false;
      for (const each of changes) {
        const next = each(record);
        if (next !== null) {
          record = next;
          changed = true;
        }
      }
      if (changed) store.put(record);
    };
    at.continue();
  };
}

export const UPGRADES: readonly ((db: IDBDatabase, upgrade: IDBTransaction) => void)[] = [
  // Version 1: the four stores. The outbox's key counts up, so reading it in key order is the order the phone queued them in.
  (db) => {
    db.createObjectStore("device", { keyPath: "key" });
    db.createObjectStore("jobs", { keyPath: "id" });
    db.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true }).createIndex("job", "job_id");
    db.createObjectStore("frames", { keyPath: "id" });
  },
  // Version 2: the outbox's events by job, kind and state, so a step is found, and queued once, without reading them all.
  (_db, upgrade) => {
    upgrade.objectStore("outbox").createIndex(STEP_INDEX, ["job_id", "kind", "state"]);
  },
  // Version 3: the jobs store held days, cards, arrivals, close-outs and starts side by side, told apart by their keys.
  // Each has a store of its own now, and what the jobs store held moves there, in today's shape, before it goes.
  (db, upgrade) => {
    db.createObjectStore("days", { keyPath: "date" });
    db.createObjectStore("cards", { keyPath: "id" });
    for (const name of ["arrivals", "closures", "starts"]) db.createObjectStore(name, { keyPath: "job_id" });
    const cursor = upgrade.objectStore("jobs").openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at === null) {
        db.deleteObjectStore("jobs");
        return;
      }
      // What an earlier build wrote: its own shape, which this step is here to read.
      const [store, record] = moved(at.value as JobsRecord);
      upgrade.objectStore(store).put({ ...record, v: RECORD_VERSION });
      at.continue();
    };
  },
  // Version 4: a card carries why a client may not go ahead after a consultation.
  // One kept before has none to offer, so its consultation closes without asking why.
  (_db, upgrade) => {
    const cursor = upgrade.objectStore("cards").openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at === null) return;
      // What an earlier build wrote, which may lack the field this step adds.
      const card = at.value as Partial<Pick<Job, "lost_reasons">>;
      if (card.lost_reasons === undefined) at.update({ ...card, lost_reasons: [] });
      at.continue();
    };
  },
  // Version 5: a card carries the hair systems the technician's kit holds (docs/decisions/0156-hair-systems-in-stock.md).
  // One kept before lists none, so its piece step takes nothing from the kit.
  (_db, upgrade) => {
    const cursor = upgrade.objectStore("cards").openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at === null) return;
      // What an earlier build wrote, which may lack the field this step adds.
      const card = at.value as Partial<Pick<Job, "kit_hair_systems">>;
      if (card.kit_hair_systems === undefined) at.update({ ...card, kit_hair_systems: [] });
      at.continue();
    };
  },
  // Version 6: every write in the outbox carries its job's start, whom a job went to, the API's ID for a refusal and
  // its tries, each none where an earlier build kept none, so what reads the outbox need not ask whether they are there.
  (_db, upgrade) => {
    const cursor = upgrade.objectStore("outbox").openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at === null) return;
      // What an earlier build wrote, which may lack the fields this step adds.
      const kept = at.value as Partial<Pick<Queued, "starts_at" | "moved" | "request_id" | "attempts" | "next_at">>;
      at.update({
        ...kept,
        starts_at: kept.starts_at ?? null,
        moved: kept.moved ?? null,
        request_id: kept.request_id ?? null,
        attempts: kept.attempts ?? 0,
        next_at: kept.next_at ?? null,
      });
      at.continue();
    };
  },
  // Version 7: a job carries the end of the client's arrival window, and a day's row its address and the next job
  // (docs/decisions/0210-booking-by-start-time.md). One kept before arrives within the half hour after its start, as
  // booking promised, and its row holds no address and no next job until the day is read again. Each record is read
  // again before it is written, so what an earlier step in this upgrade wrote to it stays.
  (_db, upgrade) => {
    const arrivesBy = (job: { readonly starts_at: string }) =>
      new Date(Date.parse(job.starts_at) + KEPT_ARRIVAL_MINUTES * 60_000).toISOString();
    eachAgain(upgrade.objectStore("days"), (value) => {
      // What an earlier build wrote, which may lack the fields this step adds.
      const day = value as Omit<KeptDay, "jobs"> & { readonly jobs: readonly Partial<JobSummary>[] };
      const jobs = day.jobs.map((job) => ({
        ...job,
        arrives_by: job.arrives_by ?? arrivesBy({ starts_at: job.starts_at ?? "" }),
        address: job.address ?? null,
        next: job.next ?? null,
      }));
      return { ...day, jobs };
    });
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, which may lack the field this step adds.
      const card = value as Omit<Job, "arrives_by"> & Partial<Pick<Job, "arrives_by">>;
      return card.arrives_by === undefined ? { ...card, arrives_by: arrivesBy(card) } : null;
    });
  },
  // Version 8: the head is measured in inches (docs/decisions/0240-consultation-rules-and-inches.md). A profile an
  // earlier build kept in centimetres, on a card, in a form half filled in or in a write still to send, is put in
  // inches, so none of it opens blank, or is sent back so.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, whose profile may give the head in centimetres.
      const card = value as { readonly profile?: { readonly fit: object } | null };
      if (card.profile === undefined || card.profile === null) return null;
      return { ...card, profile: { ...card.profile, fit: headInInches(card.profile.fit) } };
    });
    eachAgain(upgrade.objectStore("device"), (value) => {
      // What an earlier build wrote: a profile's draft may hold the head's figures as typed in centimetres.
      const record = value as { readonly key: string; readonly fit?: { readonly figures: object } };
      if (record.key !== "profile_draft" || record.fit === undefined) return null;
      return { ...record, fit: { ...record.fit, figures: headInInches(record.fit.figures) } };
    });
    eachAgain(upgrade.objectStore("outbox"), (value) => {
      // What an earlier build queued: a profile's write may send the head in centimetres.
      const queued = value as { readonly kind: string; readonly body: { readonly fit?: object } | null };
      if (queued.kind !== "profile" || queued.body?.fit === undefined) return null;
      return { ...queued, body: { ...queued.body, fit: headInInches(queued.body.fit) } };
    });
  },
  // Version 9: a day's row carries the drive to it and when to leave for it. One kept before says neither until the
  // day is read again.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("days"), (value) => {
      // What an earlier build wrote, which may lack the fields this step adds.
      const day = value as Omit<KeptDay, "jobs"> & { readonly jobs: readonly Partial<JobSummary>[] };
      const jobs = day.jobs.map((job) => ({
        ...job,
        drive_minutes: job.drive_minutes ?? null,
        leave_by: job.leave_by ?? null,
      }));
      return { ...day, jobs };
    });
  },
  // Version 10: a card carries the client's alerts and the note left for this visit
  // (docs/decisions/0242-client-record.md). One kept before says neither until the card is read again.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, which may lack the fields this step adds.
      const card = value as Partial<Pick<Job, "client_alerts" | "handoff">>;
      if (card.client_alerts !== undefined && card.handoff !== undefined) return null;
      return { ...card, client_alerts: card.client_alerts ?? [], handoff: card.handoff ?? null };
    });
  },
  // Version 11: a card carries the steps ops sent back (docs/decisions/0246-closed-and-sent-back.md). One kept before
  // says none until the card is read again.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, which may lack the field this step adds.
      const card = value as Partial<Pick<Job, "sent_back">>;
      return card.sent_back === undefined ? { ...card, sent_back: [] } : null;
    });
  },
  // Version 12: a card carries the technician's open ask that ops move the visit, and who is signed in their grade,
  // city and number (docs/decisions/0249-schedule-kit-and-me.md). One kept before says none until it is read again.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, which may lack the field this step adds.
      const card = value as Partial<Pick<Job, "reschedule_asked">>;
      return card.reschedule_asked === undefined ? { ...card, reschedule_asked: null } : null;
    });
    eachAgain(upgrade.objectStore("device"), (value) => {
      // What an earlier build wrote: who is signed in, without the fields this step adds.
      const record = value as { readonly key: string; readonly me?: Partial<Pick<Me, "grade" | "city" | "mobile">> };
      if (record.key !== "me" || record.me === undefined || record.me.mobile !== undefined) return null;
      return { ...record, me: { ...record.me, grade: null, city: null, mobile: null } };
    });
  },
  // Version 13: a card carries the client's earlier visits counted, and a day's row its drive's km
  // (docs/decisions/0258-the-technician-design-pass.md). One kept before says neither until it is read again.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, which may lack the field this step adds.
      const card = value as Partial<Pick<Job, "client_visits">>;
      return card.client_visits === undefined ? { ...card, client_visits: null } : null;
    });
    eachAgain(upgrade.objectStore("days"), (value) => {
      // What an earlier build wrote, which may lack the field this step adds.
      const day = value as Omit<KeptDay, "jobs"> & { readonly jobs: readonly Partial<JobSummary>[] };
      if (day.jobs.every((job) => job.drive_km !== undefined)) return null;
      return { ...day, jobs: day.jobs.map((job) => ({ ...job, drive_km: job.drive_km ?? null })) };
    });
  },
  // Version 14: a card carries where the visit was booked, and why a fit may not be fitted today
  // (docs/decisions/0270-the-design-checks-api-side.md). One kept before says neither until it is read again, so its
  // Can't fit today closes with no reason, as it did.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, which may lack the fields this step adds.
      const card = value as Partial<Pick<Job, "booked_via" | "not_fitted_reasons">>;
      if (card.booked_via !== undefined && card.not_fitted_reasons !== undefined) return null;
      return { ...card, booked_via: card.booked_via ?? null, not_fitted_reasons: card.not_fitted_reasons ?? [] };
    });
  },
  // Version 15: a replacement's card carries why its piece may have failed
  // (docs/decisions/0273-why-a-hair-system-failed.md). One kept before offers none until it is read again, so the piece
  // that came off early is replaced with no reason asked, as it was.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, which may lack the field this step adds.
      const card = value as Partial<Pick<Job, "failure_reasons">>;
      return card.failure_reasons === undefined ? { ...card, failure_reasons: [] } : null;
    });
  },
  // Version 16: a card's profile says when it was last measured, apart from the client's own answers
  // (docs/decisions/0384-the-questions-before-a-visit.md). Every one kept before was measured when it was recorded.
  (_db, upgrade) => {
    eachAgain(upgrade.objectStore("cards"), (value) => {
      // What an earlier build wrote, whose profile may lack the field this step adds.
      const card = value as {
        readonly profile?: { readonly recorded_at: string; readonly measured_at?: string } | null;
      };
      if (card.profile === undefined || card.profile === null || card.profile.measured_at !== undefined) return null;
      return { ...card, profile: { ...card.profile, measured_at: card.profile.recorded_at } };
    });
  },
];
