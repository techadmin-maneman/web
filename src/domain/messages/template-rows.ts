// The template a WhatsApp message goes as, from the database (docs/decisions/0435-whatsapp-templates-in-the-database.md):
// its version in force, and that version's text in each language. A row missing or broken holds no message up: it goes
// in the code's text (src/config/approved-templates.ts), and ops are told. A login code is never read here, so a fault
// in the database stops no sign-in (src/providers/codes.ts). The new words ops gave a message go before them, once
// WhatsApp has passed them in both languages (docs/decisions/0442-new-wording-goes-to-whatsapp.md).

import { z } from "zod";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import {
  approvedTemplate,
  AWAITING_APPROVAL,
  canFill,
  inForce,
  type ApprovedTemplate,
  type TemplateFill,
  type TemplateForm,
  versionsOf,
} from "../../config/approved-templates.ts";
import { HINDI_APPROVED } from "../../config/hindi-templates.ts";
import { isKnownTemplate, type TemplateName } from "../../config/message-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { createLogger, type Logger } from "../../log.ts";
import { templateRowsKey } from "../../policy/alerts.ts";
import type { AlertOnce } from "../platform/alerts.ts";
import { FORM_COLUMNS, formOf, hasStop, issueOf, numbersItsVariables } from "./template-form.ts";
import { hasWordsSql, wordedForms, wordsStatement, type WordedForms } from "./wording-in-force.ts";

/** A message's template as it goes now. */
export interface MessageTemplate {
  /** The version in force. */
  readonly name: TemplateName;
  /** Whether WhatsApp has approved it; one it has not is not sent. */
  readonly approved: boolean;
  /** Its text in each language it may go in: no Hindi until WhatsApp approves it, and neither for one never submitted. */
  readonly forms: Readonly<Record<ChatLanguage, ApprovedTemplate | null>>;
  /** The words ops gave it, which WhatsApp has passed in both languages: they go instead. Null where there are none. */
  readonly worded: WordedForms | null;
}

/** A message's template with its Hindi, which it does not go in until WhatsApp approves it. */
export interface ShownTemplate extends MessageTemplate {
  /** Its Hindi text where one waits for WhatsApp's approval; null otherwise. */
  readonly awaitingHindi: ApprovedTemplate | null;
}

/** What is wrong with a message's rows, and the template to name to ops: null where it is wrong with every one's. */
interface Fault {
  readonly template: TemplateName | null;
  readonly fault: string;
}

const LANGUAGES: readonly ChatLanguage[] = ["en", "hi"];
const LANGUAGE_NAMES: Readonly<Record<ChatLanguage, string>> = { en: "English", hi: "Hindi" };

/** A message's template as the code has it. */
function fromCode(message: TemplateName): MessageTemplate {
  const name = inForce(message);
  const hindi = HINDI_APPROVED.has(name) ? approvedTemplate(name, "hi") : null;
  return {
    name,
    approved: !AWAITING_APPROVAL.has(name),
    forms: { en: approvedTemplate(name), hi: hindi },
    worded: null,
  };
}

const Row = z
  .object({
    name: z.string().refine(isKnownTemplate, "not a template the code knows"),
    ...FORM_COLUMNS,
    status: z.enum(["approved", "awaiting"]),
  })
  .refine(numbersItsVariables, "its text and its params do not match");
type Row = z.infer<typeof Row>;

/**
 * Whether a text has lost the button that stops messages, which one that promotes must not go without: by its own
 * category, and by the code's text of `name`.
 */
function lostItsStop(
  name: TemplateName,
  { language, category, buttons }: Pick<TemplateForm, "language" | "category" | "buttons">,
): boolean {
  const needsIt = category === "marketing" || hasStop(approvedTemplate(name, language)?.buttons ?? []);
  return needsIt && !hasStop(buttons);
}

/** The first language of the new words that has lost its stop button; undefined where neither has. */
const wordedLostItsStop = (message: TemplateName, worded: WordedForms): ChatLanguage | undefined =>
  LANGUAGES.find((language) => lostItsStop(inForce(message), worded[language]));

/** The first text of a message's the code has and the rows do not, as "name in language"; undefined where none is missing. */
function missingFrom(rows: readonly Row[], message: TemplateName): string | undefined {
  return versionsOf(message)
    .flatMap((name) => LANGUAGES.map((language) => ({ name, language })))
    .filter(({ name, language }) => approvedTemplate(name, language) !== null)
    .filter(({ name, language }) => !rows.some((row) => row.name === name && row.language === language))
    .map(({ name, language }) => `${name} in ${LANGUAGE_NAMES[language]}`)[0];
}

/** Whether no template at all has a row. */
const noneHasRows = async (db: D1Database): Promise<boolean> =>
  (await db
    .prepare("SELECT 1 FROM message_template_versions v JOIN message_template_texts t ON t.name = v.name LIMIT 1")
    .first()) === null;

type RowRead = Readonly<Record<string, unknown>>;

const ROWS_SQL = `SELECT v.message, v.name, v.category, v.image_header, t.language, t.body, t.takes, t.buttons, t.status
  FROM message_template_versions v JOIN message_template_texts t ON t.name = v.name`;

/** A message's template as its rows have it, the newest version WhatsApp has approved; or what is wrong with them. */
async function fromRows(db: D1Database, message: TemplateName): Promise<MessageTemplate | Fault> {
  const [templates, words] = await db.batch<RowRead>([
    db.prepare(`${ROWS_SQL} WHERE v.message = ?1 ORDER BY v.version DESC`).bind(message),
    wordsStatement(db, [message]),
  ]);
  const results = templates?.results ?? [];
  if (results.length === 0 && (await noneHasRows(db))) return { template: null, fault: "they are empty" };
  return inForceOf(message, results, words?.results ?? []);
}

/** The version in force of a message, from its rows, newest first, and those of its new words. */
function inForceOf(
  message: TemplateName,
  results: readonly RowRead[],
  words: readonly RowRead[],
): MessageTemplate | Fault {
  const faulty = (fault: string): Fault => ({ template: message, fault });
  const rows: Row[] = [];
  for (const result of results) {
    // A version of a newer release's, while the two run side by side or after a rollback: not this code's to send or judge.
    if (typeof result.name === "string" && !isKnownTemplate(result.name)) continue;
    const row = Row.safeParse(result);
    if (!row.success) return faulty(`a row of ${String(result.name)} is broken (${issueOf(row.error)})`);
    if (lostItsStop(row.data.name, row.data)) {
      return faulty(`${row.data.name} in ${LANGUAGE_NAMES[row.data.language]} has lost its stop button`);
    }
    rows.push(row.data);
  }
  const missing = missingFrom(rows, message);
  if (missing !== undefined) return faulty(`${missing} has no row`);

  const english = rows.filter((row) => row.language === "en");
  const current = english.find((row) => row.status === "approved") ?? english.at(-1);
  if (current === undefined) return faulty("it has no row");
  const worded = wordedForms(words);
  if (typeof worded === "string") return faulty(worded);
  const stopless = worded === null ? undefined : wordedLostItsStop(message, worded);
  if (stopless !== undefined) return faulty(`its new words in ${LANGUAGE_NAMES[stopless]} have lost their stop button`);
  const hindi = rows.find((row) => row.name === current.name && row.language === "hi" && row.status === "approved");
  return {
    name: current.name,
    approved: current.status === "approved",
    forms: { en: formOf(current), hi: hindi === undefined ? null : formOf(hindi) },
    worded,
  };
}

/** The template a message has had since before ops gave it words: its rows', or the code's where they are at fault. */
export async function templateBefore(db: D1Database, message: TemplateName): Promise<MessageTemplate> {
  const rows = await fromRows(db, message);
  return "fault" in rows ? fromCode(message) : rows;
}

/** The Hindi of a template in force that waits for WhatsApp's approval, from the message's rows. */
function awaitingHindiOf(name: TemplateName, results: readonly RowRead[]): ApprovedTemplate | null {
  const rows = results.flatMap((result) => Row.safeParse(result).data ?? []);
  const waiting = rows.find((row) => row.name === name && row.language === "hi" && row.status === "awaiting");
  return waiting === undefined ? null : formOf(waiting);
}

/** Each message's template as it goes now, to show; the code's where its rows are missing or broken, as a send has it. */
export async function templatesToShow(
  db: D1Database,
  messages: readonly TemplateName[],
): Promise<ReadonlyMap<TemplateName, ShownTemplate>> {
  const [templates, words] = await db.batch<RowRead>([
    db
      .prepare(`${ROWS_SQL} WHERE v.message IN (SELECT value FROM json_each(?1)) ORDER BY v.version DESC`)
      .bind(JSON.stringify(messages)),
    wordsStatement(db, messages),
  ]);
  const rowsOf = Map.groupBy(templates?.results ?? [], ({ message }) => message);
  const wordsOf = Map.groupBy(words?.results ?? [], ({ message }) => message);
  return new Map(
    messages.map((message) => {
      const rows = rowsOf.get(message) ?? [];
      const held = inForceOf(message, rows, wordsOf.get(message) ?? []);
      if (!("fault" in held)) return [message, { ...held, awaitingHindi: awaitingHindiOf(held.name, rows) }];
      const code = fromCode(message);
      return [message, { ...code, awaitingHindi: code.forms.hi === null ? approvedTemplate(code.name, "hi") : null }];
    }),
  );
}

/** Whether a message has all its template asks for, in each language it may go in. */
const fills = ({ forms, worded }: MessageTemplate, fill: TemplateFill): boolean =>
  [forms.en, forms.hi, ...Object.values(worded ?? {})].every((form) => form === null || canFill(form, fill));

/**
 * The template a message goes as, by the name the code asks for it by: its rows', or the code's where they are missing,
 * broken or cannot be read, and ops told. Never throws, so the rows alone leave nothing unsent.
 */
export async function templateToSend(
  { db, alertOnce, log }: { readonly db: D1Database; readonly alertOnce: AlertOnce; readonly log: Logger },
  message: TemplateName,
  fill: TemplateFill,
): Promise<MessageTemplate> {
  const code = fromCode(message);
  // Never submitted to WhatsApp, so it has no rows.
  if (code.forms.en === null) return code;
  try {
    const rows = await fromRows(db, message).catch((error: unknown): Fault => {
      log.error("template_rows_unread", { template: message, error });
      return { template: null, fault: "they could not be read" };
    });
    if (!("fault" in rows) && (fills(rows, fill) || !fills(code, fill))) return rows;
    const { template, fault } =
      "fault" in rows ? rows : { template: message, fault: `${rows.name} asks for what the message does not have` };
    log.error("template_rows_fault", { template: message, fault });
    await alertOnce({ key: templateRowsKey(template), message: ALERT_WORDS.template_rows({ template, fault }) });
  } catch (error) {
    log.error("template_rows_fault_untold", { template: message, error });
  }
  return code;
}

/**
 * In SQL, 1 where WhatsApp has approved a version of a message's template or the new words ops gave it, else 0: the
 * code's answer where it has no row that says.
 */
const isApprovedSql = (message: TemplateName): string =>
  `(${hasWordsSql(`'${message}'`)} OR COALESCE((SELECT MAX(tt.status = 'approved') FROM message_template_versions tv
     JOIN message_template_texts tt ON tt.name = tv.name AND tt.language = 'en'
     WHERE tv.message = '${message}' AND tt.status IN ('approved', 'awaiting')), ${fromCode(message).approved ? "1" : "0"}))`;

/**
 * Those of the messages whose template waits for WhatsApp's approval, so none is written: by the code's lists where the
 * rows cannot be read. Never throws; ops are told by the send of what is written (`templateToSend`).
 */
export async function awaitingOf(
  db: D1Database,
  messages: readonly TemplateName[],
): Promise<ReadonlySet<TemplateName>> {
  try {
    const approved = await db
      .prepare(`SELECT ${messages.map((message) => `${isApprovedSql(message)} AS ${message}`).join(", ")}`)
      .first<Record<string, number>>();
    return new Set(messages.filter((message) => approved?.[message] !== 1));
  } catch (error) {
    createLogger().error("template_rows_unread", { templates: messages, error });
    return new Set(messages.filter((message) => !fromCode(message).approved));
  }
}
