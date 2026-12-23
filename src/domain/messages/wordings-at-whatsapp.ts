// The new words ops approved, taken to WhatsApp through MSG91, and its answers read back
// (docs/decisions/0441-new-wording-goes-to-whatsapp.md). Each language is claimed before it is sent and sent once: one
// whose answer is lost is found again by its name. The words before go out until both languages have passed
// (./wordings.ts).

import { z } from "zod";
import { approvedTemplate, inForce, type TemplateForm } from "../../config/approved-templates.ts";
import { PUBLIC_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import { isKnownTemplate } from "../../config/message-templates.ts";
import type { Msg91Settings } from "../../config/msg91.ts";
import type { Logger } from "../../log.ts";
import { samplesOf } from "../../policy/template-samples.ts";
import { createMsg91Templates, type HeldTemplate, type Submitted } from "../../providers/messaging/msg91-templates.ts";
import { templatePayload } from "../../providers/messaging/template-payload.ts";
import { FORM_COLUMNS, formOf } from "./template-form.ts";
import type { WordingStatus } from "./wordings.ts";

export interface AtWhatsApp {
  readonly db: D1Database;
  readonly msg91: Msg91Settings;
  readonly environment: EnvironmentName;
  readonly fetch: typeof fetch;
  readonly now: () => Date;
  readonly log: Logger;
}

/** The most sent in one go, so a run ends in its time; the next takes the rest. */
const AT_ONCE = 6;
/** How long a template whose answer was lost may be missing from MSG91's list before it is taken as never received. */
const LOST_AFTER_MS = 60 * 60 * 1000;
/** The reason kept for one that never reached WhatsApp. */
export const NOT_RECEIVED = "NOT_RECEIVED";

/** In SQL, whether neither language of version `w` was refused or filed as promotional. */
const STILL_OPEN = `NOT EXISTS (SELECT 1 FROM message_wording_texts o
  WHERE o.wording_id = w.id AND o.status IN ('refused', 'promotional'))`;

const Approved = z.object({
  ...FORM_COLUMNS,
  wording_id: z.string(),
  message: z.string().refine(isKnownTemplate, "not a message the code knows"),
  name: z.string(),
});
type Approved = z.infer<typeof Approved>;

/** A language's words as MSG91's API takes them, with samples for WhatsApp's reviewers. */
function submissionOf(row: Approved, { msg91, environment }: AtWhatsApp): object {
  const known = inForce(row.message);
  // One with no Hindi in the code has none among the samples either.
  const samples = samplesOf(known, approvedTemplate(known, row.language) === null ? "en" : row.language);
  const form: TemplateForm = formOf(row);
  return templatePayload(form, {
    integratedNumber: msg91.integratedNumber,
    origin: PUBLIC_ORIGIN[environment],
    samples,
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
      `SELECT t.wording_id, t.language, t.body, t.takes, t.buttons, w.message, w.name, w.category, w.image_header
       FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id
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
    const { wording_id: id, language, name } = row.data;
    const claimed = await db
      .prepare(
        `UPDATE message_wording_texts SET status = 'asked', asked_at = ?3
         WHERE wording_id = ?1 AND language = ?2 AND status = 'approved'
           AND NOT EXISTS (SELECT 1 FROM message_wording_texts o
             WHERE o.wording_id = ?1 AND o.status IN ('refused', 'promotional'))`,
      )
      .bind(id, language, now().toISOString())
      .run();
    if (claimed.meta.changes === 0) continue;
    const answer = await templates.submit(submissionOf(row.data, context));
    log.info("message_words_submitted", { template: name, language, outcome: answer.outcome });
    const next = after(answer);
    if (next === null) continue;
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
});
type Waiting = z.infer<typeof Waiting>;

/** WhatsApp's states of a template it lets nobody send. */
const NOT_SENT = new Set(["REJECTED", "PAUSED", "DISABLED", "DELETED", "PENDING_DELETION", "ARCHIVED"]);
/** WhatsApp's reasons that say a message is a promotional one. */
const PROMOTES = new Set(["INCORRECT_CATEGORY", "PROMOTIONAL"]);

interface Standing {
  readonly status: WordingStatus;
  readonly reason: string | null;
}

/** Where a text stands by WhatsApp's answer; a state we do not know changes nothing but that WhatsApp has it. */
function standingOf(text: Waiting, held: HeldTemplate): Standing {
  const reason = held.reason?.toUpperCase() ?? "";
  if (text.category === "utility" && (held.category === "MARKETING" || PROMOTES.has(reason)))
    return { status: "promotional", reason: null };
  if (NOT_SENT.has(held.status)) {
    const why = held.status === "REJECTED" && reason !== "" && reason !== "NONE" ? held.reason : held.status;
    return { status: "refused", reason: why };
  }
  if (held.status === "APPROVED") return { status: "passed", reason: null };
  return { status: text.status === "asked" ? "with_whatsapp" : text.status, reason: null };
}

/** Whether a template claimed an hour ago is nowhere: it never reached WhatsApp. */
const isLost = ({ status, asked_at }: Waiting, readAt: Date): boolean =>
  status === "asked" && asked_at !== null && Date.parse(asked_at) <= readAt.getTime() - LOST_AFTER_MS;

/**
 * Reads where WhatsApp stands on the words it has, in one request, and none where it has none; says how many changed.
 * An answer asked for before the one kept changes nothing.
 */
export async function readAnswers(context: AtWhatsApp): Promise<number> {
  const { db, msg91, now, log } = context;
  const { results } = await db
    .prepare(
      `SELECT t.wording_id, t.language, t.status, t.asked_at, w.name, w.category
       FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id
       WHERE t.status IN ('asked', 'with_whatsapp', 'passed') AND ${STILL_OPEN}`,
    )
    .all();
  if (results.length === 0) return 0;
  const waiting = results.map((result) => Waiting.parse(result));
  const readAt = now();
  const held = await createMsg91Templates(msg91, context).list();
  if (held === null) return 0;

  const answers = waiting.flatMap((text) => {
    const answer = held.find(({ name, language }) => name === text.name && language === text.language);
    if (answer === undefined && !isLost(text, readAt)) return [];
    const standing = answer === undefined ? { status: "refused", reason: NOT_RECEIVED } : standingOf(text, answer);
    return [{ id: text.wording_id, language: text.language, was: text.status, ...standing }];
  });
  if (answers.length === 0) return 0;
  // One that stands as it did is written too, so an older answer still on its way changes nothing.
  await db
    .prepare(
      `UPDATE message_wording_texts SET status = a.value ->> '$.status', reason = a.value ->> '$.reason', read_at = ?2
       FROM json_each(?1) a
       WHERE wording_id = a.value ->> '$.id' AND language = a.value ->> '$.language'
         AND message_wording_texts.status = a.value ->> '$.was' AND (read_at IS NULL OR read_at < ?2)`,
    )
    .bind(JSON.stringify(answers), readAt.toISOString())
    .run();
  const changed = answers.filter(({ status, was }) => status !== was);
  for (const { id, language, status, reason } of changed)
    log.info("message_words_answered", { wording: id, language, status, reason });
  return changed.length;
}
