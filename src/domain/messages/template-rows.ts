// The template a WhatsApp message goes as, from the database (docs/decisions/0435-whatsapp-templates-in-the-database.md):
// its version in force, and that version's text in each language. A row missing or broken holds no message up: it goes
// in the code's text (src/config/approved-templates.ts), and ops are told. A login code is never read here, so a fault
// in the database stops no sign-in (src/providers/codes.ts).

import { z } from "zod";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import {
  approvedTemplate,
  AWAITING_APPROVAL,
  canFill,
  inForce,
  NEXT_VERSION,
  type ApprovedButton,
  type ApprovedTemplate,
  type TemplateFill,
} from "../../config/approved-templates.ts";
import { HINDI_APPROVED } from "../../config/hindi-templates.ts";
import { isKnownTemplate, type TemplateName } from "../../config/message-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { createLogger, type Logger } from "../../log.ts";
import { templateRowsKey } from "../../policy/alerts.ts";
import type { AlertOnce } from "../platform/alerts.ts";

/** A message's template as it goes now. */
export interface MessageTemplate {
  /** The version in force. */
  readonly name: TemplateName;
  /** Whether WhatsApp has approved it; one it has not is not sent. */
  readonly approved: boolean;
  /** Its text in each language it may go in: no Hindi until WhatsApp approves it, and neither for one never submitted. */
  readonly forms: Readonly<Record<ChatLanguage, ApprovedTemplate | null>>;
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
  return { name, approved: !AWAITING_APPROVAL.has(name), forms: { en: approvedTemplate(name), hi: hindi } };
}

const Position = z.int().min(1);
const Label = z.string().min(1);
const Button = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("link"), label: Label, param: Position }),
  z.strictObject({ kind: z.literal("stop"), label: Label }),
  z.strictObject({ kind: z.literal("app"), label: Label }),
  z.strictObject({ kind: z.literal("review"), label: Label }),
  z.strictObject({ kind: z.literal("reply"), label: Label }),
]) satisfies z.ZodType<ApprovedButton>;

const json = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: "custom", message: "not JSON" });
    return z.NEVER;
  }
});

/** Whether a body's variables are {{1}} to {{count}}, each used. */
function numbersItsVariables(body: string, count: number): boolean {
  const used = new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1])));
  return used.size === count && [...used].every((position) => position >= 1 && position <= count);
}

const Row = z
  .object({
    name: z.string().refine(isKnownTemplate, "not a template the code knows"),
    category: z.enum(["utility", "marketing"]),
    image_header: z.union([z.literal(0), z.literal(1)]),
    language: z.enum(["en", "hi"]),
    body: z.string().min(1),
    takes: json.pipe(z.array(Position)),
    buttons: json.pipe(z.array(Button)),
    status: z.enum(["approved", "awaiting"]),
  })
  .refine(({ body, takes }) => numbersItsVariables(body, takes.length), "its text and its params do not match");
type Row = z.infer<typeof Row>;

const formOf = (row: Row): ApprovedTemplate => ({
  name: row.name,
  language: row.language,
  category: row.category,
  body: row.body,
  takes: row.takes,
  imageHeader: row.image_header === 1,
  buttons: row.buttons,
});

/** What the schema found wrong with a row, after the column it is in where it is in one. */
const issueOf = ({ issues: [issue] }: z.ZodError): string =>
  [issue?.path.join(".") ?? "", issue?.message ?? ""].filter((part) => part !== "").join(": ");

/**
 * Whether a text has lost the button that stops messages, which the code's text of it has: one that promotes must not
 * go without it.
 */
function lostItsStop({ name, language, buttons }: Row): boolean {
  const stops = (button: ApprovedButton): boolean => button.kind === "stop";
  return approvedTemplate(name, language)?.buttons.some(stops) === true && !buttons.some(stops);
}

/** The first text of a message's the code has and the rows do not, as "name in language"; undefined where none is missing. */
function missingFrom(rows: readonly Row[], message: TemplateName): string | undefined {
  const next = NEXT_VERSION[message];
  const versions = next === undefined ? [message] : [message, next];
  return versions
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

const ROWS_SQL = `SELECT v.message, v.name, v.category, v.image_header, t.language, t.body, t.takes, t.buttons, t.status
  FROM message_template_versions v JOIN message_template_texts t ON t.name = v.name`;

/** A message's template as its rows have it, the newest version WhatsApp has approved; or what is wrong with them. */
async function fromRows(db: D1Database, message: TemplateName): Promise<MessageTemplate | Fault> {
  const { results } = await db.prepare(`${ROWS_SQL} WHERE v.message = ?1 ORDER BY v.version DESC`).bind(message).all();
  if (results.length === 0 && (await noneHasRows(db))) return { template: null, fault: "they are empty" };
  return inForceOf(message, results);
}

/** The version in force of a message, from its rows, newest first. */
function inForceOf(message: TemplateName, results: readonly Record<string, unknown>[]): MessageTemplate | Fault {
  const faulty = (fault: string): Fault => ({ template: message, fault });
  const rows: Row[] = [];
  for (const result of results) {
    const row = Row.safeParse(result);
    if (!row.success) return faulty(`a row of ${String(result.name)} is broken (${issueOf(row.error)})`);
    if (lostItsStop(row.data)) {
      return faulty(`${row.data.name} in ${LANGUAGE_NAMES[row.data.language]} has lost its stop button`);
    }
    rows.push(row.data);
  }
  const missing = missingFrom(rows, message);
  if (missing !== undefined) return faulty(`${missing} has no row`);

  const english = rows.filter((row) => row.language === "en");
  const current = english.find((row) => row.status === "approved") ?? english.at(-1);
  if (current === undefined) return faulty("it has no row");
  const hindi = rows.find((row) => row.name === current.name && row.language === "hi" && row.status === "approved");
  return {
    name: current.name,
    approved: current.status === "approved",
    forms: { en: formOf(current), hi: hindi === undefined ? null : formOf(hindi) },
  };
}

/** The Hindi of a template in force that waits for WhatsApp's approval, from the message's rows. */
function awaitingHindiOf(name: TemplateName, results: readonly Record<string, unknown>[]): ApprovedTemplate | null {
  const rows = results.flatMap((result) => Row.safeParse(result).data ?? []);
  const waiting = rows.find((row) => row.name === name && row.language === "hi" && row.status === "awaiting");
  return waiting === undefined ? null : formOf(waiting);
}

/** Each message's template as it goes now, to show; the code's where its rows are missing or broken, as a send has it. */
export async function templatesToShow(
  db: D1Database,
  messages: readonly TemplateName[],
): Promise<ReadonlyMap<TemplateName, ShownTemplate>> {
  const { results } = await db
    .prepare(`${ROWS_SQL} WHERE v.message IN (SELECT value FROM json_each(?1)) ORDER BY v.version DESC`)
    .bind(JSON.stringify(messages))
    .all();
  const rowsOf = Map.groupBy(results, ({ message }) => message);
  return new Map(
    messages.map((message) => {
      const rows = rowsOf.get(message) ?? [];
      const held = inForceOf(message, rows);
      if (!("fault" in held)) return [message, { ...held, awaitingHindi: awaitingHindiOf(held.name, rows) }];
      const code = fromCode(message);
      return [message, { ...code, awaitingHindi: code.forms.hi === null ? approvedTemplate(code.name, "hi") : null }];
    }),
  );
}

/** Whether a message has all its template asks for, in each language it may go in. */
const fills = ({ forms }: MessageTemplate, fill: TemplateFill): boolean =>
  [forms.en, forms.hi].every((form) => form === null || canFill(form, fill));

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
 * In SQL, 1 where WhatsApp has approved a version of a message's template, else 0: the code's answer where it has no
 * row that says.
 */
const isApprovedSql = (message: TemplateName): string =>
  `COALESCE((SELECT MAX(tt.status = 'approved') FROM message_template_versions tv
     JOIN message_template_texts tt ON tt.name = tv.name AND tt.language = 'en'
     WHERE tv.message = '${message}' AND tt.status IN ('approved', 'awaiting')), ${fromCode(message).approved ? "1" : "0"})`;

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
