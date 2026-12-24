// The messages ops write themselves for a flow (src/policy/own-messages.ts): added with their first words, renamed or
// given another kind, and copied. Their words are versions like any message's (./wordings.ts), and one goes only while
// a flow that is on sends it. Every write names the revision it was made on, so of two people at once one is refused.

import { z } from "zod";
import type { ApprovedButton, TemplateForm } from "../../config/approved-templates.ts";
import { isKnownTemplate, type TemplateName } from "../../config/message-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { ENGINE } from "../../policy/flows.ts";
import {
  categoryOfOwn,
  isOwnMessage,
  newOwnMessageId,
  OWN_MESSAGE_KINDS,
  type OwnMessageId,
  type OwnMessageKind,
} from "../../policy/own-messages.ts";
import { isTimed, TIMED_KINDS, UNDER_LAUNCHES } from "../../policy/timed-messages.ts";
import { auditStatementWhen, opsEntry, type AuditEntry, type Written } from "../platform/audit.ts";
import { ownButtons, type OwnWords } from "./own-words.ts";
import type { OwnStep } from "../../policy/flow-walk.ts";
import { awaitingOf } from "./template-rows.ts";
import { ownFormGiven, versionStatements, type WordingRefusal } from "./wording-edits.ts";
import { hasWordsSql } from "./wording-in-force.ts";
import { messageWords, type Did, type Forms } from "./wordings.ts";

const Row = z.object({
  id: z.string().refine(isOwnMessage, "not the ID of a message ops wrote"),
  name: z.string(),
  kind: z.enum(OWN_MESSAGE_KINDS),
  about_visit: z.int(),
  copied_from: z.string().refine(isKnownTemplate, "not a template the code knows").nullable(),
  revision: z.string(),
});

export interface OwnMessageRow {
  readonly id: OwnMessageId;
  readonly name: string;
  readonly kind: OwnMessageKind;
  readonly aboutVisit: boolean;
  /** The code's message it was copied from, whose details its words say and which it goes as; null for ops' own. */
  readonly copiedFrom: TemplateName | null;
  readonly revision: string;
}

const COLUMNS = "id, name, kind, about_visit, copied_from, revision";
function messageOf(read: unknown): OwnMessageRow {
  const { about_visit, copied_from, ...message } = Row.parse(read);
  return { ...message, aboutVisit: about_visit === 1, copiedFrom: copied_from };
}

/** A message ops wrote; null where there is none by the ID. */
export async function ownMessage(db: D1Database, id: OwnMessageId): Promise<OwnMessageRow | null> {
  const read = await db.prepare(`SELECT ${COLUMNS} FROM flow_messages WHERE id = ?1`).bind(id).first();
  return read === null ? null : messageOf(read);
}

/** Every message ops wrote, the first made first. */
export async function ownMessages(db: D1Database): Promise<OwnMessageRow[]> {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM flow_messages ORDER BY made_at, id`).all();
  return results.map(messageOf);
}

/** Those of these messages ops wrote that are there, each as a flow's step sends it. */
export async function ownSteps(db: D1Database, ids: readonly OwnMessageId[]): Promise<ReadonlyMap<string, OwnStep>> {
  if (ids.length === 0) return new Map();
  const { results } = await db
    .prepare(
      `SELECT m.id, m.kind, m.copied_from, ${hasWordsSql("m.id")} AS has_words FROM flow_messages m
       WHERE m.id IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(ids))
    .all<{ id: string; kind: OwnMessageKind; copied_from: string | null; has_words: number }>();
  return new Map(
    results.flatMap(({ id, kind, copied_from: from, has_words }) =>
      from === null || isTimed(from) ? [[id, { kind, copiedFrom: from, hasWords: has_words === 1 }] as const] : [],
    ),
  );
}

/** What its words are held to; undefined for a copy of one of the code's, whose are held to the words before them. */
export const ownWordsOf = (message: OwnMessageRow | null, bookingPage: string): OwnWords | undefined =>
  message?.copiedFrom !== null ? undefined : { kind: message.kind, aboutVisit: message.aboutVisit, bookingPage };

interface FirstWords {
  readonly text: string;
  /** The label of the button to the booking page, where it has one, then the stop button's where its kind has that. */
  readonly labels: readonly string[];
}
export interface NewMessage {
  readonly name: string;
  readonly kind: OwnMessageKind;
  readonly aboutVisit: boolean;
  readonly words: { readonly en: FirstWords; readonly hi: FirstWords | null };
}

export type MessageAdded =
  | { readonly outcome: "added"; readonly id: OwnMessageId }
  | { readonly outcome: "refused"; readonly language: ChatLanguage; readonly why: WordingRefusal };

const SUBJECT = "flow_message";

/** The entry for a write that held: its revision is kept. */
const auditedAt = (
  db: D1Database,
  { action, id, detail }: { action: "add" | "set" | "copy"; id: OwnMessageId; detail: AuditEntry["detail"] },
  revision: string,
  written: Written,
): D1PreparedStatement =>
  auditStatementWhen(db, opsEntry(written, `flow_message.${action}`, { kind: SUBJECT, id }, detail), written.now, {
    sql: "EXISTS (SELECT 1 FROM flow_messages WHERE revision = ?10)",
    binds: [revision],
  });

const inserted = (db: D1Database, message: OwnMessageRow, written: Written): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO flow_messages (id, name, kind, about_visit, copied_from, revision, made_by, made_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    )
    .bind(
      message.id,
      message.name,
      message.kind,
      message.aboutVisit ? 1 : 0,
      message.copiedFrom,
      message.revision,
      written.actor.id,
      written.now.toISOString(),
    );

/** Adds a message with its first words, which wait to be approved. Its kind says its consent and its stop button. */
export async function addOwnMessage(
  db: D1Database,
  { name, kind, aboutVisit, words }: NewMessage,
  bookingPage: string,
  written: Written,
): Promise<MessageAdded> {
  const id = newOwnMessageId();
  const own: OwnWords = { kind, aboutVisit, bookingPage };
  const forms: { en: TemplateForm | null; hi: TemplateForm | null } = { en: null, hi: null };
  for (const language of ["en", "hi"] as const) {
    const given = words[language];
    if (given === null) continue;
    const form = ownFormGiven(id, { language, ...given }, own);
    if (typeof form === "string") return { outcome: "refused", language, why: form };
    forms[language] = form;
  }
  const revision = crypto.randomUUID();
  const { now } = written;
  const me: Did = { by: written.actor.id, at: now.toISOString() };
  await db.batch([
    inserted(db, { id, name, kind, aboutVisit, copiedFrom: null, revision }, written),
    ...versionStatements(db, {
      ...{ message: id, version: 1, forms, setBy: () => me, revision: crypto.randomUUID(), now },
      ownRevision: revision,
    }),
    auditedAt(db, { action: "add", id, detail: { kind } }, revision, written),
  ]);
  return { outcome: "added", id };
}

/** Words as another kind has them: filed as it is, with its stop button or without one. */
function inKind(form: TemplateForm | null, kind: OwnMessageKind): TemplateForm | null {
  if (form === null) return null;
  const links = form.buttons.filter((button: ApprovedButton) => button.kind === "link");
  return { ...form, category: categoryOfOwn(kind), buttons: [...links, ...ownButtons(kind, 0, form.language)] };
}

export type MessageChanged = { readonly outcome: "changed" | "conflict" | "kind_locked" | "in_use" | "unreadable" };

/**
 * In SQL, whether a flow sends the message ?6: one that is on, in the version in force, or any, in one that someone is
 * still in, as they finish it though it is off (a run's version is `versionOf`'s, src/domain/flows/runs.ts). A version
 * of a later release counts beside the one this release runs in its place.
 */
const IS_SENT_NOW = `EXISTS (SELECT 1 FROM flows f JOIN flow_versions v ON v.flow_id = f.id
    JOIN json_each(v.definition, '$.steps') s
  WHERE s.value ->> '$.template' = ?6 AND s.value ->> '$.off' IS NOT 1
    AND ((f.is_on = 1 AND v.live_at IS NOT NULL AND v.version >= (SELECT MAX(n.version) FROM flow_versions n
        WHERE n.flow_id = f.id AND n.live_at IS NOT NULL AND n.engine <= ${String(ENGINE)}))
      OR EXISTS (SELECT 1 FROM flow_runs r WHERE r.flow_id = f.id AND r.ended_at IS NULL
        AND COALESCE(r.on_version, r.walked_version, r.version) = v.version)))`;

/**
 * Renames a message, or gives it another kind. The kind's consent and WhatsApp's category change with it, so its words
 * of the kind before are let go, those going out included, and stand as a new version, to be approved. A copy of one of
 * the code's keeps that one's kind, and so does one a flow still sends: it would have no words to go in.
 */
export async function changeOwnMessage(
  db: D1Database,
  change: Pick<OwnMessageRow, "id" | "name" | "kind" | "revision">,
  written: Written,
): Promise<MessageChanged> {
  const { id, name, kind } = change;
  const message = await ownMessage(db, id);
  if (message?.revision !== change.revision) return { outcome: "conflict" };
  const isNewKind = message.kind !== kind;
  if (isNewKind && message.copiedFrom !== null) return { outcome: "kind_locked" };
  if (!isNewKind && message.name === name) return { outcome: "changed" };

  const revision = crypto.randomUUID();
  const at = written.now.toISOString();
  const { going, goingRevision, next, newestVersion } = await messageWords(db, id);
  if (isNewKind) {
    // A new version of words that cannot be read would be of the ones before them, or of none.
    if (next?.isUnread === true) return { outcome: "unreadable" };
    const sent = await db
      .prepare(`SELECT ${IS_SENT_NOW.replace("?6", "?1")} AS is_sent`)
      .bind(id)
      .first("is_sent");
    if (sent === 1) return { outcome: "in_use" };
  }
  const newest: Forms = next === null ? going : { en: next.texts.en?.form ?? null, hi: next.texts.hi?.form ?? null };
  const forms: Forms = { en: inKind(newest.en, kind), hi: inKind(newest.hi, kind) };
  const setBy = (language: ChatLanguage): Did | null => next?.texts[language]?.set ?? null;
  const [changed] = await db.batch([
    db
      .prepare(
        // By the newest words as they were read, too: words changed meanwhile would be lost to the new kind's version.
        `UPDATE flow_messages SET name = ?1, kind = ?2, revision = ?3, changed_by = ?4, changed_at = ?5
         WHERE id = ?6 AND revision = ?7 AND (?8 = 0 OR ((SELECT w.revision FROM message_wordings w
           WHERE w.message = ?6 AND w.let_go_at IS NULL ORDER BY w.version DESC LIMIT 1) IS ?9 AND NOT ${IS_SENT_NOW}))`,
      )
      .bind(
        name,
        kind,
        revision,
        written.actor.id,
        at,
        id,
        change.revision,
        isNewKind ? 1 : 0,
        next?.revision ?? goingRevision,
      ),
    ...(isNewKind
      ? [
          db
            .prepare(
              `UPDATE message_wordings SET let_go_at = ?1, revision = lower(hex(randomblob(16)))
               WHERE message = ?2 AND let_go_at IS NULL
                 AND EXISTS (SELECT 1 FROM flow_messages o WHERE o.id = ?2 AND o.revision = ?3)`,
            )
            .bind(at, id, revision),
        ]
      : []),
    ...(isNewKind && (forms.en !== null || forms.hi !== null)
      ? versionStatements(db, {
          ...{ message: id, version: newestVersion + 1, forms, setBy, revision: crypto.randomUUID() },
          ...{ now: written.now, ownRevision: revision },
        })
      : []),
    auditedAt(db, { action: "set", id, detail: isNewKind ? { kind } : {} }, revision, written),
  ]);
  return { outcome: changed?.meta.changes === 1 ? "changed" : "conflict" };
}

/** The message a copy is made from: ops' own, or one of the code's that a flow sends in its own time; null for no other. */
async function sourceOf(
  db: D1Database,
  from: string,
): Promise<Pick<OwnMessageRow, "kind" | "aboutVisit" | "copiedFrom"> | null> {
  if (isOwnMessage(from)) return ownMessage(db, from);
  if (!isTimed(from)) return null;
  const kind = UNDER_LAUNCHES.has(TIMED_KINDS[from]) ? "promotional" : "visit";
  return { kind, aboutVisit: false, copiedFrom: from };
}

export type MessageCopied =
  { readonly outcome: "copied"; readonly id: OwnMessageId } | { readonly outcome: "no_source" };

/**
 * What copies a message under a name of its own, with versions of its own from the start; null where it is not copied. It
 * goes as the template WhatsApp passed the first's words as until its own change; words WhatsApp has not passed in both
 * languages wait to be approved.
 */
export async function copyingMessage(
  db: D1Database,
  { from, name }: { readonly from: string; readonly name: string },
  written: Written,
): Promise<{ readonly id: OwnMessageId; readonly statements: readonly D1PreparedStatement[] } | null> {
  const source = await sourceOf(db, from);
  if (source === null || !(isOwnMessage(from) || isTimed(from))) return null;
  const { kind, aboutVisit, copiedFrom } = source;
  const { going, goingApproved, next } = await messageWords(db, from);
  const forms: Forms =
    going.en !== null || next === null ? going : { en: next.texts.en?.form ?? null, hi: next.texts.hi?.form ?? null };
  const id = newOwnMessageId();
  const revision = crypto.randomUUID();
  const { now } = written;
  const isPassed = !isTimed(from) || !(await awaitingOf(db, [from])).has(from);
  const passed =
    isPassed && going.en !== null && going.hi !== null
      ? { passed: { as: going.en.name, approved: goingApproved } }
      : {};
  const statements = [
    inserted(db, { id, name, kind, aboutVisit, copiedFrom, revision }, written),
    ...(forms.en === null && forms.hi === null
      ? []
      : versionStatements(db, {
          ...{ message: id, version: 1, forms, setBy: () => null, revision: crypto.randomUUID(), now },
          ...{ ownRevision: revision, ...passed },
        })),
    auditedAt(db, { action: "copy", id, detail: { from } }, revision, written),
  ];
  return { id, statements };
}

export async function copyMessage(
  db: D1Database,
  copy: { readonly from: string; readonly name: string },
  written: Written,
): Promise<MessageCopied> {
  const copying = await copyingMessage(db, copy, written);
  if (copying === null) return { outcome: "no_source" };
  await db.batch([...copying.statements]);
  return { outcome: "copied", id: copying.id };
}
