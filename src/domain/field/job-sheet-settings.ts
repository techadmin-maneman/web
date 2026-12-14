// The job sheet ops set in the console (docs/decisions/0087-consumables-and-stock.md;
// docs/open-points.md, item 28): each kind of visit's checklist, the reasons
// a job may be left partly done, why a client is not going ahead after a
// consultation (docs/decisions/0149-lost-reasons.md), why a hair system could not be fitted
// (docs/decisions/0270-the-design-checks-api-side.md), and why one failed
// (docs/decisions/0273-why-a-hair-system-failed.md). The technician app reads them with the job, and
// keeps them on the phone with it, so a job opened in a basement shows the list
// it was given (ADR 0053).
//
// A list ops have never saved is the committed one (src/config/job-sheet.ts).
// Once they save it, its rows are the list, in their order. An item they take
// off is retired rather than deleted: a phone may have queued it offline before
// the change reached it, and a job's summary still names it by its words.

import {
  CHECKLIST,
  FAILURE_REASONS,
  JOB_SHEET_BOUNDS,
  LOST_REASONS,
  NOT_FITTED_REASONS,
  PARTIAL_REASONS,
  type JobSheetItem,
} from "../../config/job-sheet.ts";
import { VISIT_TYPES, type VisitType } from "../../config/visit-types.ts";
import { CANNOT_SERVICE, NO_PIECE } from "../../policy/in-job-steps.ts";
import { isPlaceholder } from "../../policy/word-checks.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { freshCode } from "../../lib/slug.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";

/** One list as it stands. */
export interface JobSheetList {
  /** What the technician is offered, in order. */
  readonly items: readonly JobSheetItem[];
  /** Taken off by ops, and still understood: a phone may have queued one before it knew. */
  readonly retired: readonly JobSheetItem[];
  /** Who last saved it, and when; null while the committed list stands. */
  readonly setBy: string | null;
  readonly setAt: string | null;
}

export interface JobSheet {
  readonly checklists: Readonly<Record<VisitType, JobSheetList>>;
  readonly partialReasons: JobSheetList;
  readonly lostReasons: JobSheetList;
  readonly notFittedReasons: JobSheetList;
  readonly failureReasons: JobSheetList;
}

interface Row {
  visit_type: VisitType | null;
  code: string;
  label: string;
  /** A checklist's alone: the reasons are never on the client's record. */
  client_label?: string | null;
  retired_at: string | null;
  set_by: string;
  set_at: string;
}

const committed = (items: readonly JobSheetItem[]): JobSheetList => ({
  items,
  retired: [],
  setBy: null,
  setAt: null,
});

/** A list from its rows, in their order; the committed one where there are none. */
function listOf(rows: readonly Row[], fallback: readonly JobSheetItem[]): JobSheetList {
  if (rows.length === 0) return committed(fallback);
  const item = (row: Row): JobSheetItem =>
    row.client_label === undefined
      ? { id: row.code, label: row.label }
      : { id: row.code, label: row.label, client: row.client_label };
  const latest = rows.reduce((last, row) => (row.set_at > last.set_at ? row : last));
  return {
    items: rows.filter((row) => row.retired_at === null).map(item),
    retired: rows.filter((row) => row.retired_at !== null).map(item),
    setBy: latest.set_by,
    setAt: latest.set_at,
  };
}

/** Every list, as the technician app and the console read them. Five small reads, in one batch. */
export async function jobSheet(db: D1Database): Promise<JobSheet> {
  const [checklists, reasons, lost, notFitted, failure] = await db.batch<Row>([
    db.prepare(
      `SELECT visit_type, code, label, client_label, retired_at, set_by, set_at FROM checklist_items
       ORDER BY visit_type, position, code`,
    ),
    db.prepare(
      `SELECT NULL AS visit_type, code, label, retired_at, set_by, set_at FROM partial_reasons
       ORDER BY position, code`,
    ),
    db.prepare(
      `SELECT NULL AS visit_type, code, label, retired_at, set_by, set_at FROM lost_reasons
       ORDER BY position, code`,
    ),
    db.prepare(
      `SELECT NULL AS visit_type, code, label, retired_at, set_by, set_at FROM not_fitted_reasons
       ORDER BY position, code`,
    ),
    db.prepare(
      `SELECT NULL AS visit_type, code, label, retired_at, set_by, set_at FROM failure_reasons
       ORDER BY position, code`,
    ),
  ]);
  const byType = (type: VisitType) => (checklists?.results ?? []).filter((row) => row.visit_type === type);
  return {
    checklists: Object.fromEntries(VISIT_TYPES.map((type) => [type, listOf(byType(type), CHECKLIST[type])])) as Record<
      VisitType,
      JobSheetList
    >,
    partialReasons: listOf(reasons?.results ?? [], PARTIAL_REASONS),
    lostReasons: listOf(lost?.results ?? [], LOST_REASONS),
    notFittedReasons: listOf(notFitted?.results ?? [], NOT_FITTED_REASONS),
    failureReasons: listOf(failure?.results ?? [], FAILURE_REASONS),
  };
}

/** Each item once, by its code, where it came first. */
const onceEach = (items: readonly JobSheetItem[]): JobSheetItem[] =>
  items.filter((item, index) => items.findIndex((other) => other.id === item.id) === index);

/**
 * The checklist a job runs: its kind's, or, for a consultation and fit in one visit, the consultation's and then the
 * first fit's, an item both hold listed once (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).
 */
export function checklistOf(
  sheet: JobSheet,
  job: { readonly type: VisitType; readonly oneVisit: boolean },
): JobSheetList {
  if (!job.oneVisit) return sheet.checklists[job.type];
  const { consultation, first_fit: fit } = sheet.checklists;
  return {
    ...fit,
    items: onceEach([...consultation.items, ...fit.items]),
    retired: onceEach([...consultation.retired, ...fit.retired]),
  };
}

/** The checklist of a one visit whose client decided against the fit: the consultation's alone, as nothing is fitted. */
export const declinedChecklistOf = (sheet: JobSheet): JobSheetList => sheet.checklists.consultation;

/** Every code a list understands, retired ones included: what a phone's write is checked against. */
export const knownCodes = (list: JobSheetList): Set<string> =>
  new Set([...list.items, ...list.retired].map((item) => item.id));

/** Each code a list has ever offered, with its words. */
const labelsOf = (list: JobSheetList): Map<string, string> =>
  new Map([...list.retired, ...list.items].map((item) => [item.id, item.label]));

/** A failure as a piece keeps it: its words, and the list's code where it is one. */
export interface FailureWords {
  readonly words: string;
  readonly code: string | null;
}

/**
 * A failure's reason as sent: a code of the failure list, retired ones too, in the words it has now, with the code;
 * anything else, as the piece itself failing has always been sent, in its own words with no code.
 */
export function failureWordsOf(sheet: JobSheet, reason: string): FailureWords {
  const words = labelsOf(sheet.failureReasons).get(reason);
  return words === undefined ? { words: reason, code: null } : { words, code: reason };
}

/**
 * One item ops send: one already on the list by its code, or a new one by its words alone. A checklist's item may say
 * what the client reads, null for none; sent without, the client reads the technician's words.
 */
interface ItemSent {
  readonly code?: string | undefined;
  readonly label: string;
  readonly client?: string | null | undefined;
}

/** Which list: a kind of visit's checklist, or one of the reasons'. */
export type ListName =
  | { readonly list: "checklist"; readonly visitType: VisitType }
  | { readonly list: "partial_reason" }
  | { readonly list: "lost_reason" }
  | { readonly list: "not_fitted_reason" }
  | { readonly list: "failure_reason" };

/** Each list of reasons: where its rows are, what its audit entry names it, and the most it may hold. */
const REASON_LISTS = {
  partial_reason: { table: "partial_reasons", most: JOB_SHEET_BOUNDS.maxPartialReasons },
  lost_reason: { table: "lost_reasons", most: JOB_SHEET_BOUNDS.maxLostReasons },
  not_fitted_reason: { table: "not_fitted_reasons", most: JOB_SHEET_BOUNDS.maxNotFittedReasons },
  failure_reason: { table: "failure_reasons", most: JOB_SHEET_BOUNDS.maxFailureReasons },
} as const;

/** The list as it stands in a sheet. */
const listIn = (sheet: JobSheet, which: ListName): JobSheetList => {
  if (which.list === "checklist") return sheet.checklists[which.visitType];
  const lists = {
    partial_reason: sheet.partialReasons,
    lost_reason: sheet.lostReasons,
    not_fitted_reason: sheet.notFittedReasons,
    failure_reason: sheet.failureReasons,
  };
  return lists[which.list];
};

type ListSaved = { readonly ok: true; readonly list: JobSheetList } | Refusal<"invalid_request">;

/** Reasons no list of ops' offers: a close by one of these is read apart from a visit left partly done. */
const THE_APPS_OWN = [NO_PIECE, CANNOT_SERVICE, "no_show"] as const;

/**
 * A new item's code, from its words: "Scalp checked" is scalp_checked, and a
 * second of the same words scalp_checked_2, as is a partial reason worded as
 * one of the app's own. It never changes after, so a rename keeps what phones
 * and summaries already hold.
 */
const codeFor = (label: string, taken: ReadonlySet<string>): string => freshCode(label, 40, "item", taken);

/** What is wrong with a list ops sent, by the field a form can point at; none when it may be saved. */
function refusalsOf(which: ListName, sent: readonly ItemSent[], known: ReadonlySet<string>): string[] {
  const most = which.list === "checklist" ? JOB_SHEET_BOUNDS.maxChecklistItems : REASON_LISTS[which.list].most;
  if (sent.length === 0 || sent.length > most) return ["items"];
  const fields: string[] = [];
  const codes = new Set<string>();
  const labels = new Set<string>();
  sent.forEach((item, index) => {
    const label = item.label.trim().toLowerCase();
    const tooLong = item.label.trim().length > JOB_SHEET_BOUNDS.maxLabel;
    if (label === "" || tooLong || labels.has(label) || isPlaceholder(label)) {
      fields.push(`items.${String(index)}.label`);
    }
    labels.add(label);
    const client = item.client?.trim();
    if (client !== undefined && (client === "" || client.length > JOB_SHEET_BOUNDS.maxLabel || isPlaceholder(client))) {
      fields.push(`items.${String(index)}.client`);
    }
    if (item.code === undefined) return;
    if (!known.has(item.code) || codes.has(item.code)) fields.push(`items.${String(index)}.code`);
    codes.add(item.code);
  });
  return fields;
}

/**
 * Saves a list as ops sent it, in its order, with its audit entry in the same
 * batch. An item sent with its code keeps it, with the words sent; one without
 * is new and gets one; one left out is retired, and one sent again is back.
 */
export async function saveList(
  db: D1Database,
  input: {
    readonly which: ListName;
    readonly items: readonly ItemSent[];
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<ListSaved> {
  const { which, items, actor, requestId, now } = input;
  const sheet = await jobSheet(db);
  const was = listIn(sheet, which);
  const known = knownCodes(was);
  const fields = refusalsOf(which, items, known);
  if (fields.length > 0) return refusal("invalid_request", fields);

  const at = now.toISOString();
  const taken = new Set(which.list === "partial_reason" ? [...known, ...THE_APPS_OWN] : known);
  const kept: JobSheetItem[] = items.map((item) => {
    const code = item.code ?? codeFor(item.label.trim(), taken);
    taken.add(code);
    const label = item.label.trim();
    if (which.list !== "checklist") return { id: code, label };
    return { id: code, label, client: item.client === undefined ? label : (item.client?.trim() ?? null) };
  });
  const keptCodes = new Set(kept.map((item) => item.id));
  const wasLabels = labelsOf(was);
  const takenOff = [...was.items, ...was.retired].filter((item) => !keptCodes.has(item.id));
  const alreadyRetired = new Set(was.retired.map((item) => item.id));

  // What is taken off stands after the list. An item retired before keeps the moment it went (the statement's
  // COALESCE); one taken off now goes now; one sent again is back.
  const rows = [
    ...kept.map((item, position) => ({ ...item, position, retiredAt: null as string | null })),
    ...takenOff.map((item, index) => ({ ...item, position: kept.length + index, retiredAt: at })),
  ];
  const renamed = kept.filter((item) => wasLabels.has(item.id) && wasLabels.get(item.id) !== item.label).length;

  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "job_sheet.set",
        subject: {
          kind: "job_sheet",
          id: which.list === "checklist" ? `checklist/${which.visitType}` : REASON_LISTS[which.list].table,
        },
        requestId,
        detail: {
          items: kept.length,
          added: kept.filter((item) => !known.has(item.id)).length,
          renamed,
          retired: takenOff.filter((item) => !alreadyRetired.has(item.id)).length,
        },
      },
      now,
    ),
    ...rows.map((row) =>
      which.list === "checklist"
        ? db
            .prepare(
              `INSERT INTO checklist_items (visit_type, code, label, client_label, position, retired_at, set_by, set_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
               ON CONFLICT (visit_type, code) DO UPDATE SET label = excluded.label,
                 client_label = excluded.client_label, position = excluded.position,
                 retired_at = ${RETIRED_AT("checklist_items")}, set_by = excluded.set_by, set_at = excluded.set_at`,
            )
            .bind(which.visitType, row.id, row.label, row.client ?? null, row.position, row.retiredAt, actor.id, at)
        : db
            .prepare(
              `INSERT INTO ${REASON_LISTS[which.list].table} (code, label, position, retired_at, set_by, set_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6)
               ON CONFLICT (code) DO UPDATE SET label = excluded.label, position = excluded.position,
                 retired_at = ${RETIRED_AT(REASON_LISTS[which.list].table)}, set_by = excluded.set_by,
                 set_at = excluded.set_at`,
            )
            .bind(row.id, row.label, row.position, row.retiredAt, actor.id, at),
    ),
  ]);

  const saved = await jobSheet(db);
  return { ok: true, list: listIn(saved, which) };
}

/** Back on the list is not retired; still off it keeps the moment it first went. */
const RETIRED_AT = (table: "checklist_items" | (typeof REASON_LISTS)[keyof typeof REASON_LISTS]["table"]) =>
  `CASE WHEN excluded.retired_at IS NULL THEN NULL ELSE COALESCE(${table}.retired_at, excluded.retired_at) END`;
