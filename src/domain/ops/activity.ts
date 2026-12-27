// The audit log read back for the console's Activity page (docs/decisions/0031-access-and-audit.md): every entry,
// newest first, narrowed by who made it, the area it is in, what was done, one client's whole record, one visit, or the
// days it fell on (docs/decisions/0394-activity-by-person-area-and-action.md), with each person and each record named
// as the console knows them. A page at a time, each going on from the last.

import { inForce } from "../../config/approved-templates.ts";
import type { Surface } from "../../config/environments.ts";
import { isKnownTemplate } from "../../config/message-templates.ts";
import { recordsOfSql, standingRecordSql } from "../../lib/second-numbers.ts";
import { instantsOf } from "../../lib/india-time.ts";
import { AUDIT_ACTIONS, type AuditAction, type AuditActor } from "../platform/audit.ts";
import { z } from "zod";
import { channelNamed } from "../../policy/channels.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { leadGroupNameSql } from "../../policy/lead-groups.ts";
import { OPS_SETTINGS } from "../../policy/ops-settings.ts";
import { VISIT_TYPE_NAMES, type VisitType } from "../../config/visit-types.ts";
import { wordLine } from "../words/catalogue.ts";
import {
  areaOfAction,
  CALL_AREAS,
  CALL_KINDS,
  doneByAction,
  type ActivityArea,
  type ActivityKind,
} from "./activity-areas.ts";

/** How many entries a page holds. */
const ACTIVITY_PAGE = 50;

interface ActivityFilter {
  /** One kind of person, or what nobody did: a job of ours, or another system's token. */
  readonly actorKind?: AuditActor["kind"] | "automatic" | undefined;
  /** A member of staff's e-mail, a service token's client ID, or a client's or a technician's ID. */
  readonly actor?: string | undefined;
  readonly action?: AuditAction | undefined;
  readonly area?: ActivityArea | undefined;
  readonly kind?: ActivityKind | undefined;
  /** One client: everything they did, and everything done to their record and what belongs to it. */
  readonly person?: string | undefined;
  /** One visit, and the holds that booked it. */
  readonly visit?: string | undefined;
  /** India dates, both included. */
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  /** The page goes on from the entry before this one. */
  readonly before?: number | undefined;
  /** The calls that only read, as each page a member of staff opens makes, shown too; else what changed alone. */
  readonly reads?: boolean | undefined;
}

interface ActivityEntry {
  readonly id: number;
  readonly at: string;
  readonly surface: Surface;
  /** Named where the console knows a name: a client not erased, a technician, a service token's label. */
  readonly actor: { readonly kind: AuditActor["kind"]; readonly id: string; readonly name: string | null };
  readonly action: AuditAction;
  /**
   * The record touched, by its kind and ID, and its name or number where it has one: a setting by its title, a visit
   * by its client's name.
   */
  readonly subject: { readonly kind: string; readonly id: string; readonly label: string | null } | null;
  readonly detail: Readonly<Record<string, unknown>> | null;
}

interface ActivityPage {
  readonly entries: readonly ActivityEntry[];
  /** What to ask with as `before` for the page after, or null when this one reaches the start of the log. */
  readonly nextBefore: number | null;
}

/** A kind of record an entry may name that belongs to one client: the rows it is kept in, as r, and whose each is. */
interface ClientsOwn {
  readonly kind: string;
  readonly rows: string;
  readonly person: string;
}

const CLIENTS_OWN: readonly ClientsOwn[] = [
  { kind: "appointment", rows: "appointments r", person: "r.person_id" },
  { kind: "hold", rows: "slot_holds r", person: "r.person_id" },
  { kind: "slot_hold", rows: "slot_holds r", person: "r.person_id" },
  // It stays with the record it was asked on, merged since or not.
  { kind: "number_change", rows: "number_change_requests r", person: standingRecordSql("r.person_id") },
  { kind: "deletion", rows: "deletion_requests r", person: "r.person_id" },
  { kind: "grievance", rows: "grievances r", person: "r.person_id" },
  { kind: "no_show_dispute", rows: "no_show_disputes r", person: "r.person_id" },
  {
    kind: "no_show_case",
    rows: "no_show_cases r JOIN appointments v ON v.id = r.appointment_id",
    person: "v.person_id",
  },
  { kind: "consent", rows: "consents r", person: "r.person_id" },
  { kind: "credit_ledger", rows: "credit_ledger r", person: "r.person_id" },
  { kind: "referral", rows: "referral_attributions r", person: "r.referred_person_id" },
  { kind: "conversation", rows: "conversations r", person: "r.person_id" },
  { kind: "remedy", rows: "remedies r", person: "r.person_id" },
  { kind: "call_ask", rows: "call_asks r", person: "r.person_id" },
  { kind: "call", rows: "calls r", person: "r.person_id" },
  { kind: "custom_order", rows: "custom_orders r", person: "r.person_id" },
  {
    kind: "dispatch_move",
    rows: "dispatch_moves r JOIN appointments v ON v.id = r.appointment_id",
    person: "v.person_id",
  },
  {
    kind: "move_proposal",
    rows: "move_proposals r JOIN appointments v ON v.id = r.appointment_id",
    person: "v.person_id",
  },
];

/**
 * An entry that says whose a chat was made or ceased to be: about whom it names, whoever the chat is with by now, or whose
 * record theirs has been merged into.
 */
const CHANGED_HANDS = "a.action IN ('chat.link', 'chat.save', 'chat.unlink')";
const WHOSE_IT_WAS = standingRecordSql("json_extract(a.detail, '$.person')");

/** Any record of the client asked for, ?4. */
const theirs = [
  `(${CHANGED_HANDS} AND ${WHOSE_IT_WAS} = ?4)`,
  ...CLIENTS_OWN.map(({ kind, rows, person }) => {
    const own = `a.subject_kind = '${kind}' AND a.subject_id IN (SELECT r.id FROM ${rows} WHERE ${person} = ?4)`;
    return kind === "conversation" ? `(${own} AND NOT ${CHANGED_HANDS})` : `(${own})`;
  }),
].join("\n         OR ");

/** A client's record by the client's name, unless they gave none or were erased. */
const clientsName = CLIENTS_OWN.filter(({ kind }) => kind !== "conversation")
  .map(
    ({ kind, rows, person }) =>
      `WHEN '${kind}' THEN (SELECT NULLIF(p.name, '') FROM ${rows} JOIN people p ON p.id = ${person}
                              WHERE r.id = a.subject_id AND p.erased_at IS NULL)`,
  )
  .join("\n      ");

/** An entry about a person, by their name: the client's whose record it has been merged into, where it has. */
const personsName = `(SELECT NULLIF(name, '') FROM people
        WHERE id = ${standingRecordSql("a.subject_id")} AND erased_at IS NULL)`;

/** A service or a price, its kind and its tier or code: the service's name, else the hair patch's. */
const serviceName = (kind: string, tier: string): string => `COALESCE(
        (SELECT name FROM services WHERE kind = ${kind} AND tier = ${tier}),
        (SELECT name FROM consumables WHERE ${kind} = 'hair_system' AND code = ${tier}))`;

/** By a subject's ID, "first_fit/classic" or "hair_system/hs-1". */
const SERVICE_NAME = serviceName(
  "substr(a.subject_id, 1, instr(a.subject_id, '/') - 1)",
  "substr(a.subject_id, instr(a.subject_id, '/') + 1)",
);

/** A record's name as its entry kept it, for one deleted since. */
const KEPT_NAME = "json_extract(a.detail, '$.name')";

const CALL = "a.action IN ('ops.call', 'client.call', 'tech.call')";

/** What a call is, by the first of `rules` its words match: "POST /api/visits/…/cancel", or its path alone. */
const ruled = (words: string, rules: readonly (readonly [string, string])[]): string =>
  `(SELECT CASE ${rules.map(([pattern, is]) => `WHEN c.said GLOB '${pattern}' THEN '${is}'`).join("\n        ")} END
      FROM (SELECT ${words} AS said LIMIT 1) c)`;

const METHOD = "COALESCE(json_extract(a.detail, '$.method'), '')";
const PATH = "COALESCE(json_extract(a.detail, '$.path'), '')";

/** Whether the call changed anything: one that read, or only asked what it would do, did not. */
const CHANGES = `(${METHOD} <> 'GET'
             -- A call that only asked what it would do, cancelling a visit or launching a pincode, changed nothing.
             AND json_extract(a.detail, '$.asks') IS NULL
             AND ${PATH} NOT GLOB '*/find'
             AND ${PATH} NOT GLOB '*/search'
             -- A link to upload a photograph to changes nothing until the photograph is recorded.
             AND ${PATH} NOT GLOB '*/upload-url')`;

const REFUSED = `EXISTS (SELECT 1 FROM audit_log f INDEXED BY audit_log_by_request
                   WHERE f.request_id = a.request_id AND f.action = 'call.refused')`;

const ACTIVITY_SQL = `
  SELECT a.id, a.at, a.surface, a.actor_kind, a.actor, a.action, a.subject_kind, a.subject_id, a.detail,
    (SELECT r.detail FROM audit_log r INDEXED BY audit_log_by_request
      WHERE r.request_id = a.request_id AND r.action = 'call.refused') AS refused,
    CASE a.actor_kind
      WHEN 'client' THEN (SELECT NULLIF(name, '') FROM people WHERE id = ${standingRecordSql("a.actor")} AND erased_at IS NULL)
      WHEN 'technician' THEN (SELECT name FROM technicians WHERE id = a.actor)
      WHEN 'service' THEN (SELECT label FROM staff_service_tokens WHERE client_id = a.actor)
    END AS actor_name,
    CASE a.subject_kind
      WHEN 'person' THEN ${personsName}
      WHEN 'client' THEN ${personsName}
      WHEN 'consumable' THEN COALESCE((SELECT name FROM consumables WHERE code = a.subject_id), ${KEPT_NAME})
      WHEN 'tool' THEN (SELECT code FROM stock_units WHERE id = a.subject_id)
      WHEN 'kit_template' THEN COALESCE((SELECT name FROM kit_templates WHERE id = a.subject_id), ${KEPT_NAME})
      WHEN 'purchase_order' THEN (SELECT 'PO-' || printf('%04d', number) FROM purchase_orders WHERE id = a.subject_id)
      WHEN 'count_task' THEN (SELECT p.name FROM count_tasks t JOIN stock_places p ON p.id = t.place_id
                               WHERE t.id = a.subject_id)
      WHEN 'supplier' THEN (SELECT name FROM suppliers WHERE id = a.subject_id)
      WHEN 'technician' THEN (SELECT name FROM technicians WHERE id = a.subject_id)
      WHEN 'stock_place' THEN (SELECT name FROM stock_places WHERE id = a.subject_id)
      WHEN 'referral_channel' THEN (SELECT name FROM referral_channels WHERE id = a.subject_id)
      WHEN 'discount_code' THEN COALESCE(
        (SELECT code FROM discount_codes WHERE id = a.subject_id),
        (SELECT min(code) || ' and ' || (count(*) - 1) || ' more' FROM discount_codes WHERE batch_id = a.subject_id
          HAVING count(*) > 1),
        json_extract(a.detail, '$.code'))
      WHEN 'campaign_link' THEN COALESCE((SELECT name FROM campaign_links WHERE id = a.subject_id), ${KEPT_NAME},
                                         json_extract(a.detail, '$.slug'))
      WHEN 'service' THEN ${SERVICE_NAME}
      WHEN 'price' THEN ${SERVICE_NAME}
      WHEN 'city' THEN ${serviceName("json_extract(a.detail, '$.item')", "json_extract(a.detail, '$.tier')")}
      WHEN 'package' THEN COALESCE((SELECT name FROM services WHERE kind = 'first_fit' AND tier = a.subject_id),
                                   ${KEPT_NAME})
      WHEN 'pay_grade' THEN COALESCE((SELECT name FROM pay_grades WHERE id = a.subject_id), ${KEPT_NAME})
      WHEN 'service_token' THEN COALESCE((SELECT label FROM staff_service_tokens WHERE client_id = a.subject_id),
                                         ${KEPT_NAME})
      WHEN 'qc_point' THEN COALESCE((SELECT name FROM qc_points WHERE id = a.subject_id), ${KEPT_NAME})
      WHEN 'gst_registration' THEN (SELECT state FROM cities WHERE state_code = a.subject_id LIMIT 1)
      WHEN 'demand_event' THEN (SELECT name FROM demand_events WHERE id = a.subject_id)
      WHEN 'launch' THEN (SELECT city FROM pincode_launches WHERE id = a.subject_id)
      WHEN 'plan_line' THEN (SELECT i.name FROM plan_lines l JOIN consumables i ON i.code = l.consumable_code
                              WHERE l.id = a.subject_id)
      WHEN 'piece_return' THEN (SELECT piece_code FROM piece_returns WHERE id = a.subject_id)
      WHEN 'spend' THEN (SELECT channel FROM spend_entries WHERE id = a.subject_id)
      WHEN 'flow' THEN COALESCE((SELECT name FROM flows WHERE id = a.subject_id), ${KEPT_NAME})
      WHEN 'quick_reply' THEN (SELECT title FROM quick_replies WHERE id = a.subject_id)
      WHEN 'flow_message' THEN (SELECT name FROM flow_messages WHERE id = a.subject_id)
      WHEN 'message_words' THEN (SELECT name FROM flow_messages WHERE id = a.subject_id)
      WHEN 'call_words' THEN (SELECT name FROM flows WHERE id = a.subject_id)
      WHEN 'call_kind' THEN (SELECT name FROM call_kinds WHERE id = a.subject_id)
      WHEN 'library_item' THEN (SELECT name FROM library_items WHERE id = a.subject_id)
      WHEN 'recall' THEN (SELECT 'RC-' || printf('%04d', number) FROM recalls WHERE id = a.subject_id)
      WHEN 'supplier_claim' THEN (SELECT 'CL-' || printf('%04d', number) FROM supplier_claims WHERE id = a.subject_id)
      WHEN 'custom_order' THEN (SELECT 'CU-' || printf('%04d', number) FROM custom_orders WHERE id = a.subject_id)
      WHEN 'leave_request' THEN (SELECT t.name FROM leave_requests l JOIN technicians t ON t.id = l.technician_id
                                  WHERE l.id = a.subject_id)
      WHEN 'cohort' THEN (SELECT name FROM usage_cohorts WHERE posthog_id = CAST(a.subject_id AS INTEGER))
      WHEN 'lead_group' THEN ${leadGroupNameSql("a.subject_id")}
      WHEN 'conversation' THEN (SELECT NULLIF(p.name, '') FROM people p WHERE p.erased_at IS NULL AND p.id =
        iif(${CHANGED_HANDS}, ${WHOSE_IT_WAS}, (SELECT r.person_id FROM conversations r WHERE r.id = a.subject_id)))
      ${clientsName}
    END AS subject_label
  FROM audit_log a
  WHERE (?1 IS NULL OR a.actor_kind = ?1 OR (?1 = 'automatic' AND a.actor_kind IN ('system', 'service')))
    AND (?2 IS NULL OR a.actor = ?2)
    AND (?3 IS NULL OR a.action = ?3)
    AND (?4 IS NULL OR (a.actor_kind = 'client' AND a.actor IN ${recordsOfSql("?4")})
         OR (a.subject_kind IN ('person', 'client') AND a.subject_id IN ${recordsOfSql("?4")})
         OR ${theirs})
    AND (?5 IS NULL OR (a.subject_kind = 'appointment' AND a.subject_id = ?5)
         OR (a.subject_kind IN ('hold', 'slot_hold') AND a.subject_id IN (SELECT id FROM slot_holds WHERE appointment_id = ?5)))
    AND (?6 IS NULL OR a.at >= ?6)
    AND (?7 IS NULL OR a.at < ?7)
    AND (?8 IS NULL OR a.id < ?8)
    -- A refusal is told on the call it refused, never as a row of its own.
    AND a.action <> 'call.refused'
    -- A count's items are told by the count they were counted in.
    AND (a.action <> 'stock.count' OR NOT EXISTS (SELECT 1 FROM audit_log t INDEXED BY audit_log_by_request
                                                  WHERE t.request_id = a.request_id AND t.action = 'count_task.count'))
    -- First, as it is the cheapest: the pages opened, most of the log, are left out before their words are matched.
    AND (?10 = 1 OR NOT ${CALL} OR ${CHANGES})
    AND (?11 IS NULL OR CASE WHEN ${CALL} THEN ${ruled(PATH, CALL_AREAS)} = ?11
                             ELSE a.action IN (SELECT value FROM json_each(?12)) END)
    AND (?13 IS NULL OR (?13 = 'refused' AND ${REFUSED})
         OR (?13 <> 'refused' AND CASE WHEN ${CALL}
               THEN ${CHANGES} AND ${ruled(`${METHOD} || ' ' || ${PATH}`, CALL_KINDS)} = ?13 AND NOT ${REFUSED}
               ELSE a.action IN (SELECT value FROM json_each(?14)) END))
    AND (?10 = 1 OR NOT ${CALL}
         OR (NOT EXISTS (SELECT 1 FROM audit_log o INDEXED BY audit_log_by_request
                              WHERE o.request_id = a.request_id AND o.id <> a.id
                                AND o.action NOT IN ('ops.call', 'client.call', 'tech.call', 'call.refused'))
             -- A call whose own action is logged beside it, by the same person within seconds, is that action. One
             -- refused has none: what stands beside it is another's, as where several are deleted one after another.
             AND (${REFUSED}
                  OR NOT EXISTS (SELECT 1 FROM audit_log d INDEXED BY audit_log_actor
                                  WHERE d.actor_kind = a.actor_kind AND d.actor = a.actor
                                    AND d.at BETWEEN strftime('%Y-%m-%dT%H:%M:%fZ', a.at, '-5 seconds')
                                                 AND strftime('%Y-%m-%dT%H:%M:%fZ', a.at, '+5 seconds')
                                    AND d.action NOT IN ('ops.call', 'client.call', 'tech.call', 'call.refused')))))
  ORDER BY a.id DESC
  LIMIT ?9`;

/** A row as the log's CHECKs and AUDIT_ACTIONS keep it: no other surface, kind of actor or action is written. */
interface Row {
  id: number;
  at: string;
  surface: Surface;
  actor_kind: AuditActor["kind"];
  actor: string;
  action: AuditAction;
  subject_kind: string | null;
  subject_id: string | null;
  detail: string | null;
  /** The refusal written under the same request, where the API refused the call. */
  refused: string | null;
  actor_name: string | null;
  subject_label: string | null;
}

/** The job sheet's lists other than a checklist, as the console heads them. */
const REASON_LISTS: Readonly<Partial<Record<string, string>>> = {
  partial_reasons: "Partial reasons",
  lost_reasons: "Reasons not going ahead",
  not_fitted_reasons: "Reasons not fitted",
  failure_reasons: "Reasons a hair patch failed",
};

/** The late fees the price book keeps beside the services, as the console names them. */
const LATE_FEES: Readonly<Partial<Record<string, string>>> = {
  late_fee_first_fit: "Late fee on a first fit",
  late_fee_replacement: "Late fee on a replacement",
};

/** A job sheet's list by its heading: "First fit checklist", "Partial reasons". */
function jobSheetList(id: string): string | null {
  const [list = "", type = ""] = id.split("/");
  if (list !== "checklist") return REASON_LISTS[list] ?? null;
  return Object.hasOwn(VISIT_TYPE_NAMES, type) ? `${VISIT_TYPE_NAMES[type as VisitType]} checklist` : null;
}

const settingTitle = (name: unknown): string | null =>
  OPS_SETTINGS.find((setting) => setting.name === name)?.title ?? null;

/** A message ops gave new words, by the version of it that goes: "Messages, visit_reminder_v1". */
const messagePlace = (message: string): string | null =>
  isKnownTemplate(message) ? `Messages, ${inForce(message)}` : null;

/** Where a line the Words page changes, or a message it once did, is read: "Home, the first screen". */
function wordsPlace(key: string): string | null {
  const line = wordLine(key);
  return line === undefined ? messagePlace(key.replace(/^message:/, "")) : `${line.group}, ${line.where}`;
}

/** A price by its service, else the late fee it is. */
const priceLabel = (item: string, read: string | null): string | null => read ?? LATE_FEES[item] ?? null;

/** What was set apart for a city, where it was one thing: a rule, by its title, or a price, by what it is of. */
function cityLabel(city: string, read: string | null, detail: Readonly<Record<string, unknown>> | null): string | null {
  const rule = settingTitle(detail?.rule);
  if (rule !== null) return `${rule}, ${city}`;
  const price = typeof detail?.item === "string" ? priceLabel(detail.item, read) : null;
  return price === null ? null : `${price} in ${city}`;
}

/**
 * A record's name as Activity says it: a setting by its title, a job sheet's list by its heading, a late fee by what
 * it is, spend by its channel, the rest as the log's read gave it.
 */
function labelOf(
  { kind, id }: { readonly kind: string; readonly id: string },
  read: string | null,
  detail: Readonly<Record<string, unknown>> | null,
): string | null {
  if (kind === "setting") return settingTitle(id);
  if (kind === "job_sheet") return jobSheetList(id);
  if (kind === "price") return priceLabel(id.split("/")[0] ?? "", read);
  if (kind === "city") return cityLabel(id, read, detail);
  if (kind === "spend") return read === null ? null : channelNamed(read);
  if (kind === "word") return wordsPlace(id);
  if (kind === "message_words") return messagePlace(id) ?? read;
  return read;
}

/** The record an entry touched; a role's, which its entry keeps in its detail, with the name it had. */
function subjectOf(row: Row, detail: Readonly<Record<string, unknown>> | null): ActivityEntry["subject"] {
  const [kind, id] = [row.subject_kind, row.subject_id];
  if (kind !== null && id !== null) return { kind, id, label: labelOf({ kind, id }, row.subject_label, detail) };
  if (typeof detail?.role !== "string" || typeof detail.name !== "string") return null;
  return { kind: "role", id: detail.role, label: detail.name };
}

function entryOf(row: Row): ActivityEntry {
  const detail = detailOf(row);
  return {
    id: row.id,
    at: row.at,
    surface: row.surface,
    actor: { kind: row.actor_kind, id: row.actor, name: row.actor_name },
    action: row.action,
    subject: subjectOf(row, detail),
    detail,
  };
}

const DETAIL = z.record(z.string(), z.unknown());

/** The entry's detail, with a refused call's status and code under `refused`. */
function detailOf(row: Row): Record<string, unknown> | null {
  const detail = row.detail === null ? null : storedJson(DETAIL, row.detail, "audit_log.detail");
  if (row.refused === null) return detail;
  return { ...detail, refused: storedJson(DETAIL, row.refused, "audit_log.detail") };
}

/** The actions of their own that `is` holds of, as the search takes them. */
const actionsThat = (is: (action: AuditAction) => boolean): string => JSON.stringify(AUDIT_ACTIONS.filter(is));

/** One page of the log, newest first, as `filter` narrows it. */
export async function activity(db: D1Database, filter: ActivityFilter): Promise<ActivityPage> {
  const { since, until } = instantsOf(filter);
  const { results } = await db
    .prepare(ACTIVITY_SQL)
    .bind(
      filter.actorKind ?? null,
      filter.actor ?? null,
      filter.action ?? null,
      filter.person ?? null,
      filter.visit ?? null,
      since,
      until,
      filter.before ?? null,
      ACTIVITY_PAGE + 1,
      filter.reads === true ? 1 : 0,
      filter.area ?? null,
      filter.area === undefined ? null : actionsThat((action) => areaOfAction(action) === filter.area),
      filter.kind ?? null,
      filter.kind === undefined ? null : actionsThat((action) => doneByAction(action) === filter.kind),
    )
    .all<Row>();
  const entries = results.slice(0, ACTIVITY_PAGE).map(entryOf);
  return { entries, nextBefore: results.length > ACTIVITY_PAGE ? (entries.at(-1)?.id ?? null) : null };
}
