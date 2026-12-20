// A client's hair profile (docs/decisions/0106-a-clients-hair-profile.md; src/policy/hair-profile.ts): every version
// of the fit spec and the history, the technician's and ops', and the client's own answers to the questions before a
// visit (docs/decisions/0385-the-questions-before-a-visit.md), which fill in what the version before them left out.
//
// A version is the whole profile as it stood when it was recorded: the phone and the console each start from the
// latest and send it back whole, so the latest version is the profile, and a replacement is ordered to it. None is
// ever changed; an erasure blanks every one (migration 0064 holds the table to that).
//
// The history is health information, recorded with the fit spec. This file and the export are all
// that read it; nothing here logs it, audits it or hands it to a queue, so it never reaches Zoho CRM or Books.
//
// What a version no longer records is read for the export alone.

import type { VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { standingRecordSql } from "../../lib/second-numbers.ts";
import {
  historyProblems,
  questionsLeft,
  type ClientStage,
  type Attachment,
  type Colour,
  type Density,
  type HairQuestions,
  type NorwoodStage,
  type Remedy,
  REMEDIES,
  RETIRED_AS_READ,
  RETIRED_CENTIMETRES,
  RETIRED_FIELDS,
} from "../../policy/hair-profile.ts";
import { auditStatementIfWritten, type AuditEntry } from "../platform/audit.ts";
import { serviceOf } from "../booking/services.ts";
import { z } from "zod";
import { storedJson } from "../../lib/stored-json.ts";

export interface FitSpec {
  readonly norwood_stage: NorwoodStage | null;
  readonly base_width_in: number | null;
  readonly base_length_in: number | null;
  readonly colour: Colour | null;
  readonly grey_percent: number | null;
  readonly density_percent: Density | null;
  /** The product, by the tier of its first-fit service. */
  readonly product: string | null;
  readonly attachment: Attachment | null;
}

export interface History {
  readonly remedies: Remedy[];
  readonly transplant_year: number | null;
  readonly skin_and_allergies: string | null;
}

export interface HairProfile {
  /** The version's own ID, which a write names as the one it started from. */
  readonly id: string;
  readonly recorded_at: string;
  /**
   * When a technician or ops last recorded the profile; null where all it holds is the client's own answers. Earlier
   * than recorded_at where the client has answered since.
   */
  readonly measured_at: string | null;
  readonly fit: FitSpec & typeof RETIRED_AS_READ & { readonly product_name: string | null };
  readonly history: History | null;
}

interface HairProfileVersion extends HairProfile {
  readonly recorded_by:
    | { readonly kind: "technician"; readonly name: string | null }
    | { readonly kind: "ops"; readonly staff: string }
    | { readonly kind: "client" };
  /** The visit it was taken at, its day in India; null for a correction, and for the client's answers. */
  readonly visit: { readonly id: string; readonly date: string | null; readonly type: VisitType | null } | null;
}

/** What the technician's write came to: the version recorded, or had been, or the fields it was refused for. */
type VisitWrite =
  | {
      readonly kind: "recorded";
      readonly replayed: boolean;
      readonly versionId: string;
      /** It was taken from a version older than the one it has now replaced as the latest. */
      readonly fromOlder: boolean;
    }
  | { readonly kind: "invalid"; readonly fields: string[] };

/** What ops' correction came to: recorded, refused by its fields, or the latest moved on since the form was read. */
type Correction =
  { readonly kind: "recorded" } | { readonly kind: "invalid"; readonly fields: string[] } | { readonly kind: "moved" };

/** The fit spec's columns, in the order the table and the API name them. */
export const FIT_COLUMNS = [
  "norwood_stage",
  "base_width_in",
  "base_length_in",
  "colour",
  "grey_percent",
  "density_percent",
  "product",
  "attachment",
] as const satisfies readonly (keyof FitSpec)[];

const HISTORY_COLUMNS = ["remedies", "transplant_year", "skin_and_allergies"] as const;

type VersionRow = FitSpec & {
  id: string;
  created_at: string;
  measured_at: string | null;
  appointment_id: string | null;
  technician_id: string | null;
  technician_name: string | null;
  staff: string | null;
  window_start: string | null;
  visit_type: VisitType | null;
  product_name: string | null;
  /** A JSON array of codes. */
  remedies: string | null;
  transplant_year: number | null;
  skin_and_allergies: string | null;
};

/** In SQL, whether a version is one a technician or ops recorded, and not the client's own answers. */
const OURS = "(technician_id IS NOT NULL OR staff IS NOT NULL)";

const listed = (columns: readonly string[]): string => columns.map((column) => `h.${column}`).join(", ");

/** What a version says besides its fit spec and history. */
const ABOUT = `h.id, h.created_at, h.appointment_id, h.technician_id, h.staff, t.name AS technician_name, a.window_start,
  a.type AS visit_type, s.name AS product_name,
  (SELECT MAX(m.created_at) FROM hair_profiles m
   WHERE m.person_id = h.person_id AND m.created_at <= h.created_at AND ${OURS}) AS measured_at`;

/** The client's versions, newest first. */
const VERSIONS = `FROM hair_profiles h
  LEFT JOIN technicians t ON t.id = h.technician_id
  LEFT JOIN appointments a ON a.id = h.appointment_id
  LEFT JOIN services s ON s.kind = 'first_fit' AND s.tier = h.product
  WHERE h.person_id = ?1
  ORDER BY h.created_at DESC, h.rowid DESC`;

const SELECT_VERSIONS = `SELECT ${ABOUT}, ${listed([...FIT_COLUMNS, ...HISTORY_COLUMNS])} ${VERSIONS}`;

/** Every version of the client's profile, newest first. */
export async function versionsOf(db: D1Database, personId: string): Promise<HairProfileVersion[]> {
  const { results } = await db.prepare(SELECT_VERSIONS).bind(personId).all<VersionRow>();
  return results.map(versionOf);
}

/** The client's profile as it stands: their latest version, or null before one is recorded. */
export async function latestProfile(db: D1Database, personId: string): Promise<HairProfile | null> {
  const row = await db.prepare(`${SELECT_VERSIONS} LIMIT 1`).bind(personId).first<VersionRow>();
  return row === null ? null : profileOf(row);
}

/**
 * The technician's profile step at a visit. It lands whatever the latest is, since the technician measured the client
 * in person; one taken from an older version than the latest says so, for ops to be told. The route answers a replay
 * before it gets here (profileLanded); two sends of one event at once still write one version, which the unique index
 * settles, and the one that lost is answered as a replay.
 */
export async function recordAtVisit(
  db: D1Database,
  input: {
    readonly personId: string;
    readonly appointmentId: string;
    readonly technicianId: string;
    readonly eventId: string;
    readonly fit: FitSpec;
    readonly history: History | null;
    /** The version the phone's form started from; null where the client had none. */
    readonly basedOn: string | null;
    readonly now: Date;
    /** What else the client told them on the step, written with it. */
    readonly alongside: readonly D1PreparedStatement[];
  },
): Promise<VisitWrite> {
  const fields = await problemsOf(db, input.fit, input.history, input.now);
  if (fields.length > 0) return { kind: "invalid", fields };

  const latest = await latestIdOf(db, input.personId);
  const id = crypto.randomUUID();
  const version = insertVersion(db, { ...input, id, recordedBy: input });
  const [written] = await db.batch([version, ...input.alongside]);
  const replayed = written?.meta.changes === 0;
  return { kind: "recorded", replayed, versionId: id, fromOlder: !replayed && latest !== input.basedOn };
}

/**
 * Ops' correction, on the client's page: a new version under the member of staff, audited in the same batch by the
 * client's ID and the version's alone. It is written only while the version the form started from is still the
 * latest, which the statement itself checks, so a correction never silently replaces one made since.
 */
export async function correctByOps(
  db: D1Database,
  input: {
    readonly personId: string;
    readonly staff: string;
    readonly fit: FitSpec;
    readonly history: History | null;
    /** The latest version as the form read it; null where the client had none. */
    readonly basedOn: string | null;
    readonly now: Date;
    readonly audit: Omit<AuditEntry, "action" | "subject" | "detail">;
  },
): Promise<Correction> {
  const fields = await problemsOf(db, input.fit, input.history, input.now);
  if (fields.length > 0) return { kind: "invalid", fields };

  const id = crypto.randomUUID();
  const { personId, fit, history, now } = input;
  const entry = {
    ...input.audit,
    action: "hair_profile.correct" as const,
    subject: { kind: "person", id: personId },
    detail: { version: id },
  };
  const [written] = await db.batch([
    insertVersion(db, { id, personId, recordedBy: { staff: input.staff }, fit, history, now }, input.basedOn),
    auditStatementIfWritten(db, entry, now, { table: "hair_profiles", id }),
  ]);
  return (written?.meta.changes ?? 0) > 0 ? { kind: "recorded" } : { kind: "moved" };
}

/**
 * The client's own answers to the questions before a visit: a new version, the latest with what it left out filled in.
 * What we have already is kept, and an answer to it dropped; the first time they answer is the only one that counts.
 * One recorded by anyone meanwhile is read, and its blanks filled instead.
 */
export async function recordFromClient(
  db: D1Database,
  personId: string,
  answers: {
    /** Null where they are not sure. */
    readonly stage: ClientStage | null;
    readonly remedies: readonly Remedy[];
    readonly skinAndAllergies: string | null;
  },
  now: Date,
): Promise<void> {
  const [latest, answered] = await Promise.all([latestProfile(db, personId), hasAnswered(db, personId)]);
  const asked = questionsLeft(latest, answered);
  if (asked === null) return;

  const fit = { ...latest?.fit, ...(asked.stage ? { norwood_stage: answers.stage } : {}) };
  const history = {
    remedies: asked.remedies ? [...answers.remedies] : (latest?.history?.remedies ?? []),
    transplant_year: latest?.history?.transplant_year ?? null,
    skin_and_allergies: asked.skin ? answers.skinAndAllergies : (latest?.history?.skin_and_allergies ?? null),
  };
  // After the version it fills in, which may have been recorded since `now`, so it is the latest.
  const at = latest === null ? now : new Date(Math.max(now.getTime(), Date.parse(latest.recorded_at) + 1));
  const version = { id: crypto.randomUUID(), personId, recordedBy: "client" as const, fit, history, now: at };
  const written = await insertVersion(db, version, latest?.id ?? null).run();
  if (written.meta.changes > 0) return;
  const here = db.prepare(`SELECT id FROM people WHERE id = ${standingRecordSql("?1")} AND erased_at IS NULL`);
  const standing = await here.bind(personId).first<string>("id");
  if (standing !== null) await recordFromClient(db, standing, answers, now);
}

/** Whether the client has answered the questions before a visit. */
async function hasAnswered(db: D1Database, personId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 FROM hair_profiles WHERE person_id = ?1 AND NOT ${OURS} LIMIT 1`)
    .bind(personId)
    .first();
  return row !== null;
}

/** What the client is still to be asked before a visit; null for nothing. */
export async function hairQuestionsFor(db: D1Database, personId: string): Promise<HairQuestions | null> {
  return questionsLeft(...(await Promise.all([latestProfile(db, personId), hasAnswered(db, personId)])));
}

/** In SQL, whether `person` is still to be asked anything before a visit, as questionsLeft has it. */
export const hasHairQuestionsSql = (person: string): string =>
  `(NOT EXISTS (SELECT 1 FROM hair_profiles h WHERE h.person_id = ${person} AND NOT ${OURS})
    AND COALESCE((SELECT h.norwood_stage IS NULL OR h.remedies IS NULL OR h.remedies = '[]' FROM hair_profiles h
      WHERE h.person_id = ${person} ORDER BY h.created_at DESC, h.rowid DESC LIMIT 1), 1))`;

/** Whether a technician or ops have recorded the client's profile, which a first fit is made to. */
export async function isMeasured(db: D1Database, personId: string): Promise<boolean> {
  return ((await latestProfile(db, personId))?.measured_at ?? null) !== null;
}

/** The client's latest version's ID, the person bound to the parameter named. */
const latestIdQuery = (person: string): string =>
  `SELECT id FROM hair_profiles WHERE person_id = ${person} ORDER BY created_at DESC, rowid DESC LIMIT 1`;

/** What a hair system is matched to a client by: the product and the base, colour, grey and density. */
export interface FitToMatch {
  readonly product: string | null;
  readonly base_width_in: number | null;
  readonly base_length_in: number | null;
  readonly colour: string | null;
  readonly grey_percent: number | null;
  readonly density_percent: number | null;
}

/**
 * Each client's latest fit, of the clients named, for matching the hair system their fit needs (the stock demand,
 * src/domain/purchasing/stock-demand.ts): the spec alone, never the history or who took it. The client's own answers
 * change nothing a hair system is matched by, and alone are no fit.
 */
export async function latestFits(db: D1Database, people: readonly string[]): Promise<Map<string, FitToMatch>> {
  const { results } = await db
    .prepare(
      `SELECT person_id, product, base_width_in, base_length_in, colour, grey_percent, density_percent
       FROM hair_profiles WHERE person_id IN (SELECT value FROM json_each(?1)) AND ${OURS}
       ORDER BY created_at DESC, rowid DESC`,
    )
    .bind(JSON.stringify(people))
    .all<FitToMatch & { person_id: string }>();
  const latest = new Map<string, FitToMatch>();
  for (const row of results) if (!latest.has(row.person_id)) latest.set(row.person_id, row);
  return latest;
}

/**
 * The hair system the client's profile recommends, by the tier of its first-fit service: the latest version's, as a
 * first fit is offered (src/domain/visits/next-visit.ts) and the client's Home recaps the consultation. Null for none.
 */
export const recommendedProduct = (db: D1Database, personId: string): Promise<string | null> =>
  db
    .prepare(`SELECT ${recommendedProductSql("?1")} AS product`)
    .bind(personId)
    .first<string>("product");

/** In SQL, whether `blank` is so of `person`'s latest fit, as latestFits reads it; and where there is none. */
export const latestFitIsSql = (person: string, blank: string): string =>
  `COALESCE((SELECT ${blank} FROM hair_profiles WHERE person_id = ${person} AND ${OURS}
     ORDER BY created_at DESC, rowid DESC LIMIT 1), 1)`;

/** In SQL, the product the latest version of `person`'s profile recommends; null for none (docs/decisions/0211-packages.md). */
export const recommendedProductSql = (person: string): string =>
  `(SELECT h.product FROM hair_profiles h WHERE h.person_id = ${person} ORDER BY h.created_at DESC, h.rowid DESC LIMIT 1)`;

/** In SQL, whether any version of any client's profile names `product`, which a package so named is kept for. */
export const productNamedSql = (product: string): string =>
  `EXISTS (SELECT 1 FROM hair_profiles WHERE product = ${product})`;

/** The ID of the client's latest version; null before one is recorded. */
function latestIdOf(db: D1Database, personId: string): Promise<string | null> {
  return db.prepare(latestIdQuery("?1")).bind(personId).first<string>("id");
}

/** An erasure's: every version of the person's profile blanked, field by field, the record of who took each kept. */
export function blankProfiles(db: D1Database, personId: string): D1PreparedStatement {
  const blanked = [...FIT_COLUMNS, ...RETIRED_FIELDS, ...RETIRED_CENTIMETRES, ...HISTORY_COLUMNS]
    .map((column) => `${column} = NULL`)
    .join(", ");
  return db.prepare(`UPDATE hair_profiles SET ${blanked} WHERE person_id = ?1`).bind(personId);
}

type ExportedRow = VersionRow & Record<(typeof RETIRED_FIELDS)[number], number | string | null>;

/**
 * Every version, oldest first, as the export a client asks for gives it: the history with it, and whatever it holds of
 * what is no longer recorded.
 */
export async function exportedProfiles(db: D1Database, personId: string): Promise<Record<string, unknown>[]> {
  const { results } = await db
    .prepare(`SELECT ${ABOUT}, ${listed([...FIT_COLUMNS, ...RETIRED_FIELDS, ...HISTORY_COLUMNS])} ${VERSIONS}`)
    .bind(personId)
    .all<ExportedRow>();
  return results.reverse().map((row) => {
    const version = versionOf(row);
    return {
      recorded_at: version.recorded_at,
      recorded_by: version.recorded_by.kind,
      ...version.fit,
      ...Object.fromEntries(RETIRED_FIELDS.flatMap((field) => (row[field] === null ? [] : [[field, row[field]]]))),
      ...(version.history ?? {}),
    };
  });
}

/** Whether the phone's event has already landed at the visit, so a replay of it is answered as the first. */
export async function profileLanded(db: D1Database, appointmentId: string, eventId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM hair_profiles WHERE appointment_id = ?1 AND event_id = ?2")
    .bind(appointmentId, eventId)
    .first();
  return row !== null;
}

/** When the visit's first version was recorded, for the card's steps done; null before one was. */
export async function profileTakenAt(db: D1Database, appointmentId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT MIN(created_at) AS at FROM hair_profiles WHERE appointment_id = ?1")
    .bind(appointmentId)
    .first<{ at: string | null }>();
  return row?.at ?? null;
}

/** The fields that do not hold: a product the services table holds as no first fit's, and a history that clashes. */
async function problemsOf(db: D1Database, fit: FitSpec, history: History | null, now: Date): Promise<string[]> {
  const fields: string[] = [];
  if (fit.product !== null && (await serviceOf(db, "first_fit", fit.product)) === null) fields.push("fit.product");
  if (history !== null) fields.push(...historyProblems(history, now).map((field) => `history.${field}`));
  return fields;
}

type RecordedBy =
  | { readonly appointmentId: string; readonly eventId: string; readonly technicianId: string }
  | { readonly staff: string }
  | "client";

/** The person is the write's second value, or whoever their record was merged into since it was read. */
const PERSON = standingRecordSql("?2");
/** An erasure in the same instant leaves nothing behind. */
const NOT_ERASED = `EXISTS (SELECT 1 FROM people WHERE id = ${PERSON} AND erased_at IS NULL)`;

/**
 * A version, written once, and never for a person erased: a second of the same event at a visit is ignored, for the
 * unique index to settle. Given `whileLatestIs`, it is written only while that is the client's latest version's ID
 * (null: while they have none).
 */
export function insertVersion(
  db: D1Database,
  version: {
    readonly id: string;
    readonly personId: string;
    readonly recordedBy: RecordedBy;
    /** What was not taken may be left out. */
    readonly fit: Partial<FitSpec>;
    readonly history: History | null;
    readonly now: Date;
  },
  whileLatestIs?: string | null,
): D1PreparedStatement {
  const by = version.recordedBy;
  const atVisit = by !== "client" && "technicianId" in by ? by : null;
  const staff = by !== "client" && "staff" in by ? by.staff : null;
  const history = version.history;
  const columns = [
    "id",
    "person_id",
    "appointment_id",
    "event_id",
    "technician_id",
    "staff",
    "created_at",
    ...FIT_COLUMNS,
    ...HISTORY_COLUMNS,
  ];
  const values = [
    version.id,
    version.personId,
    atVisit?.appointmentId ?? null,
    atVisit?.eventId ?? null,
    atVisit?.technicianId ?? null,
    staff,
    version.now.toISOString(),
    ...FIT_COLUMNS.map((column) => version.fit[column] ?? null),
    history === null ? null : JSON.stringify(history.remedies),
    history?.transplant_year ?? null,
    history?.skin_and_allergies ?? null,
  ];
  const placeholders = values.map((_, index) => (index === 1 ? PERSON : `?${String(index + 1)}`)).join(", ");
  if (whileLatestIs === undefined) {
    return db
      .prepare(
        `INSERT INTO hair_profiles (${columns.join(", ")}) SELECT ${placeholders} WHERE ${NOT_ERASED}
         ON CONFLICT (appointment_id, event_id) DO NOTHING`,
      )
      .bind(...values);
  }
  // IS, unlike =, takes null for null: a client with no version yet.
  const latest = `?${String(values.length + 1)}`;
  return db
    .prepare(
      `INSERT INTO hair_profiles (${columns.join(", ")})
       SELECT ${placeholders} WHERE ${NOT_ERASED} AND (${latestIdQuery(PERSON)}) IS ${latest}`,
    )
    .bind(...values, whileLatestIs);
}

function fitOf(row: VersionRow): HairProfile["fit"] {
  return {
    norwood_stage: row.norwood_stage,
    base_width_in: row.base_width_in,
    base_length_in: row.base_length_in,
    colour: row.colour,
    grey_percent: row.grey_percent,
    density_percent: row.density_percent,
    product: row.product,
    attachment: row.attachment,
    product_name: row.product_name,
    ...RETIRED_AS_READ,
  };
}

/** The remedies a version's history keeps. */
const REMEDIES_KEPT = z.array(z.enum(REMEDIES));

/** The history a version holds; null where none was recorded, or it was blanked. */
function storedHistory(row: VersionRow): History | null {
  if (row.remedies === null && row.transplant_year === null && row.skin_and_allergies === null) return null;
  return {
    remedies: row.remedies === null ? [] : storedJson(REMEDIES_KEPT, row.remedies, "hair_profile_versions.remedies"),
    transplant_year: row.transplant_year,
    skin_and_allergies: row.skin_and_allergies,
  };
}

function profileOf(row: VersionRow): HairProfile {
  const { id, created_at: recorded_at, measured_at } = row;
  return { id, recorded_at, measured_at, fit: fitOf(row), history: storedHistory(row) };
}

function recordedBy(row: VersionRow): HairProfileVersion["recorded_by"] {
  if (row.staff !== null) return { kind: "ops", staff: row.staff };
  if (row.technician_id === null) return { kind: "client" };
  return { kind: "technician", name: row.technician_name === null ? null : firstNameOf(row.technician_name) };
}

function versionOf(row: VersionRow): HairProfileVersion {
  return {
    ...profileOf(row),
    recorded_by: recordedBy(row),
    visit:
      row.appointment_id === null
        ? null
        : {
            id: row.appointment_id,
            date: row.window_start === null ? null : indiaDate(new Date(row.window_start)),
            type: row.visit_type,
          },
  };
}

/** The statement that reads which of these visits recorded a hair profile, for a batch (src/domain/visits/live-visit.ts). */
export function profiledVisitsStatement(db: D1Database, appointmentIds: readonly string[]): D1PreparedStatement {
  const marks = appointmentIds.map((_, at) => `?${String(at + 1)}`).join(", ");
  return db
    .prepare(`SELECT DISTINCT appointment_id FROM hair_profiles WHERE appointment_id IN (${marks})`)
    .bind(...appointmentIds);
}
