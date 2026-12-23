// The new words ops approved, taken to WhatsApp through MSG91, and its answers read back
// (docs/decisions/0442-new-wording-goes-to-whatsapp.md). Each language is claimed before it is sent and sent once: one
// whose answer is lost is found again by its name. The words before go out until both languages have passed
// (./wordings.ts).

import { z } from "zod";
import type { TemplateForm } from "../../config/approved-templates.ts";
import { PUBLIC_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import { isKnownTemplate } from "../../config/message-templates.ts";
import type { Msg91Settings } from "../../config/msg91.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import { isOwnMessage, type WordedMessage } from "../../policy/own-messages.ts";
import { createMsg91Templates, type HeldTemplate, type Submitted } from "../../providers/messaging/msg91-templates.ts";
import { templatePayload } from "../../providers/messaging/template-payload.ts";
import { FORM_COLUMNS, formOf } from "./template-form.ts";
import { wordedSamplesOf } from "./template-samples.ts";
import { passedSql, sentAsSql } from "./wording-in-force.ts";
import { NOT_RECEIVED, type WordingStatus } from "./wordings.ts";

export interface AtWhatsApp {
  readonly db: D1Database;
  readonly msg91: Msg91Settings;
  readonly environment: EnvironmentName;
  readonly fetch: typeof fetch;
  readonly now: () => Date;
  readonly log: Logger;
  /** The outside calls left to the run, or to the request. */
  readonly budget: CallBudget;
}

/** The most sent in one go, so a run ends in its time; the next takes the rest. */
export const AT_ONCE = 6;
/** How long a template whose answer was lost may be missing from MSG91's list before it is taken as never received. */
const LOST_AFTER_MS = 60 * 60 * 1000;
/** How long one MSG91 took may be missing from its list: never in it, it was not received; in it once, it was deleted. */
const UNLISTED_AFTER_MS = 24 * 60 * 60 * 1000;

/** In SQL, whether version `w` was not let go, and neither language of it refused or filed as promotional. */
const STILL_OPEN = `w.let_go_at IS NULL AND NOT EXISTS (SELECT 1 FROM message_wording_texts o
  WHERE o.wording_id = w.id AND o.status IN ('refused', 'promotional'))`;

const isWorded = (message: string): message is WordedMessage => isKnownTemplate(message) || isOwnMessage(message);

const Approved = z.object({
  ...FORM_COLUMNS,
  wording_id: z.string(),
  /** The message its details are of: the one it was copied from, where it was. */
  message: z.string().refine(isWorded, "not a message the code knows, nor one of ops' own"),
  name: z.string(),
});
type Approved = z.infer<typeof Approved>;

/** A language's words as MSG91's API takes them, with samples for WhatsApp's reviewers. */
function submissionOf(row: Approved, { msg91, environment }: AtWhatsApp): object {
  const form: TemplateForm = formOf(row);
  return templatePayload(form, {
    integratedNumber: msg91.integratedNumber,
    origin: PUBLIC_ORIGIN[environment],
    samples: wordedSamplesOf(row.message, row.language),
  });
}

/** What a submission's answer makes of the text; null leaves it claimed, for the check to find by its name. */
function after(answer: Submitted): { readonly status: WordingStatus; readonly reason: string | null } | null {
  switch (answer.outcome) {
    case "taken":
      return { status: "with_whatsapp", reason: null };
    case "refused":
      return { status: "refused", reason: answer.reason };
    case "not_now":
      return { status: "approved", reason: null };
    case "unknown":
      return null;
  }
}

/** Sends WhatsApp the words we approved that it has not been sent, and says how many it took. */
export async function submitApproved(context: AtWhatsApp): Promise<number> {
  const { db, msg91, now, log } = context;
  if (msg91.submitsWords !== true) return 0;
  const { results } = await db
    .prepare(
      `SELECT t.wording_id, t.language, t.body, t.takes, t.buttons, COALESCE(m.copied_from, w.message) AS message, w.name,
         w.category, w.image_header
       FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id
         LEFT JOIN flow_messages m ON m.id = w.message
       WHERE t.status = 'approved' AND ${STILL_OPEN} ORDER BY w.approved_at, t.language LIMIT ${String(AT_ONCE)}`,
    )
    .all();
  const templates = createMsg91Templates(msg91, context);
  let taken = 0;
  for (const result of results) {
    const row = Approved.safeParse(result);
    if (!row.success) {
      log.error("message_words_broken", { wording: result.wording_id, error: row.error });
      continue;
    }
    if (!context.budget.spend(1)) break;
    const { wording_id: id, language, name } = row.data;
    const claimed = await db
      .prepare(
        // By the name read with the words: an approval since taken back has words of its own, under another.
        `UPDATE message_wording_texts SET status = 'asked', asked_at = ?3
         WHERE wording_id = (SELECT w.id FROM message_wordings w WHERE w.id = ?1 AND w.name = ?4 AND ${STILL_OPEN})
           AND language = ?2 AND status = 'approved'`,
      )
      .bind(id, language, now().toISOString(), name)
      .run();
    if (claimed.meta.changes === 0) continue;
    const answer = await templates.submit(submissionOf(row.data, context));
    log.info("message_words_submitted", { template: name, language, outcome: answer.outcome });
    if (answer.outcome === "refused")
      log.warn("message_words_refused", { template: name, language, said: answer.said });
    const next = after(answer);
    // No answer we can read: the rest wait for the next run, rather than be claimed and lost too.
    if (next === null) break;
    await db
      .prepare(
        `UPDATE message_wording_texts SET status = ?3, reason = ?4
         WHERE wording_id = ?1 AND language = ?2 AND status = 'asked'`,
      )
      .bind(id, language, next.status, next.reason)
      .run();
    if (answer.outcome === "taken") taken += 1;
    // Our key or its limit, not these words: the rest would fare the same, and wait for the next run.
    if (answer.outcome === "not_now") break;
  }
  return taken;
}

const Waiting = z.object({
  wording_id: z.string(),
  language: z.enum(["en", "hi"]),
  name: z.string(),
  category: z.enum(["utility", "marketing"]),
  status: z.enum(["asked", "with_whatsapp", "passed"]),
  asked_at: z.string().nullable(),
  read_at: z.string().nullable(),
  missing_at: z.string().nullable(),
});
type Waiting = z.infer<typeof Waiting>;

/** WhatsApp's states of a template it lets nobody send. */
const NOT_SENT = new Set(["REJECTED", "PAUSED", "DISABLED", "DELETED", "PENDING_DELETION", "ARCHIVED"]);
/** WhatsApp's states of one it has yet to settle. */
const UNSETTLED = new Set(["PENDING", "IN_APPEAL", "LIMIT_EXCEEDED"]);
/** WhatsApp's reasons that say a message is a promotional one. */
const PROMOTES = new Set(["INCORRECT_CATEGORY", "PROMOTIONAL"]);

interface Standing {
  readonly status: WordingStatus;
  readonly reason: string | null;
}

/** Where a text stands by WhatsApp's answer; null where the answer settles nothing. */
function settledBy(text: Waiting, held: HeldTemplate): Standing | null {
  const reason = held.reason?.toUpperCase() ?? "";
  if (text.category === "utility" && (held.category === "MARKETING" || PROMOTES.has(reason)))
    return { status: "promotional", reason: null };
  if (NOT_SENT.has(held.status)) {
    const why = held.status === "REJECTED" && reason !== "" && reason !== "NONE" ? held.reason : held.status;
    return { status: "refused", reason: why };
  }
  // Passed only once it says how it files it: with no category it could be a promotional one.
  if (held.status === "APPROVED" && (held.category !== null || text.category === "marketing"))
    return { status: "passed", reason: null };
  return null;
}

/**
 * Where a text not in the list stands: never received, where it has had its time there and was never seen in it;
 * deleted, where it was seen and has been missing for a day; null while neither.
 */
function unlisted({ status, asked_at, read_at, missing_at }: Waiting, readAt: Date): Standing | null {
  const past = (since: string | null, wait: number) => since !== null && Date.parse(since) <= readAt.getTime() - wait;
  if (read_at !== null) return past(missing_at, UNLISTED_AFTER_MS) ? { status: "refused", reason: "DELETED" } : null;
  const waits = status === "asked" ? LOST_AFTER_MS : UNLISTED_AFTER_MS;
  return past(asked_at, waits) ? { status: "refused", reason: NOT_RECEIVED } : null;
}

/**
 * Reads where WhatsApp stands on the words it has, in one request, and none where it has none; says how many changed.
 * Null where the run has no call left for it, or MSG91 gave no list we can read. An answer asked for before the one kept
 * changes nothing.
 */
export async function readAnswers(context: AtWhatsApp): Promise<number | null> {
  const { db, msg91, now, log } = context;
  const { results } = await db
    .prepare(
      // Of a version one language of which ended, the other is still read until WhatsApp has answered it too.
      `SELECT t.wording_id, t.language, t.status, t.asked_at, t.read_at, t.missing_at, ${sentAsSql("w")} AS name, w.category
       FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id
       WHERE w.let_go_at IS NULL
         AND (t.status IN ('asked', 'with_whatsapp') OR (t.status = 'passed' AND ${STILL_OPEN}))`,
    )
    .all();
  if (results.length === 0) return 0;
  const waiting = results.flatMap((result) => {
    const row = Waiting.safeParse(result);
    if (!row.success) log.error("message_words_broken", { wording: result.wording_id, error: row.error });
    return row.data ?? [];
  });
  if (!context.budget.spend(1)) return null;
  const readAt = now();
  const held = await createMsg91Templates(msg91, context).list();
  if (held === null) return null;

  /** An answer that settles nothing changes nothing but that WhatsApp has the text; one we cannot place is logged. */
  const standingOf = (text: Waiting, answer: HeldTemplate): Standing => {
    const settled = settledBy(text, answer);
    if (settled !== null) return settled;
    const { status, category } = answer;
    if (!UNSETTLED.has(status))
      log.warn("message_words_unclear", { template: text.name, language: text.language, status, category });
    return { status: text.status === "asked" ? "with_whatsapp" : text.status, reason: null };
  };

  const read = waiting.map((text) => {
    const answer = held.find(({ name, language }) => name === text.name && language === text.language);
    const standing = answer === undefined ? unlisted(text, readAt) : standingOf(text, answer);
    return { id: text.wording_id, language: text.language, was: text.status, standing };
  });
  const answers = read.flatMap(({ standing, ...text }) => (standing === null ? [] : [{ ...text, ...standing }]));
  const missing = read.filter(({ standing }) => standing === null);
  // One that stands as it did is written too, so an older answer still on its way changes nothing.
  await db.batch([
    db
      .prepare(
        `UPDATE message_wording_texts SET status = a.value ->> '$.status', reason = a.value ->> '$.reason', read_at = ?2,
           missing_at = NULL
         FROM json_each(?1) a
         WHERE wording_id = a.value ->> '$.id' AND language = a.value ->> '$.language'
           AND message_wording_texts.status = a.value ->> '$.was' AND (read_at IS NULL OR read_at < ?2)`,
      )
      .bind(JSON.stringify(answers), readAt.toISOString()),
    db
      .prepare(
        `UPDATE message_wordings SET went_out_at = ?2
         WHERE id IN (SELECT value ->> '$.id' FROM json_each(?1)) AND went_out_at IS NULL
           AND let_go_at IS NULL AND ${passedSql("id")}`,
      )
      .bind(JSON.stringify(answers), readAt.toISOString()),
    db
      .prepare(
        // One never seen in the list has no answer to be missing after: its time runs from when it was sent.
        `UPDATE message_wording_texts SET missing_at = ?2
         FROM json_each(?1) a
         WHERE wording_id = a.value ->> '$.id' AND language = a.value ->> '$.language'
           AND missing_at IS NULL AND read_at < ?2`,
      )
      .bind(JSON.stringify(missing), readAt.toISOString()),
  ]);
  const changed = answers.filter(({ status, was }) => status !== was);
  for (const { id, language, status, reason } of changed)
    log.info("message_words_answered", { wording: id, language, status, reason });
  return changed.length;
}
