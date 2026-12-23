// The words ops give a flow's message (docs/decisions/0441-new-wording-goes-to-whatsapp.md): a version at a time, in
// English and in Hindi, begun from the words going out and approved once for both. ./wordings-at-whatsapp.ts takes them
// to WhatsApp from there. Every write names the revision it was made on, so of two people at once one is refused.

import { z } from "zod";
import { renumbered, type ApprovedButton, type TemplateForm } from "../../config/approved-templates.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { wordRefusal, type WordRefusal } from "../../policy/word-checks.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { FORM_COLUMNS, formOf, numbersItsVariables } from "./template-form.ts";
import { templateBefore } from "./template-rows.ts";

/**
 * Where a language of a version stands: ours to approve, approved, claimed to be sent with no answer yet, with WhatsApp,
 * passed by it, refused, or filed as promotional where we asked for utility.
 */
const STATUSES = ["draft", "approved", "asked", "with_whatsapp", "passed", "refused", "promotional"] as const;
export type WordingStatus = (typeof STATUSES)[number];

/** The longest a message may be, in characters. */
export const LONGEST_MESSAGE = 550;
/** The longest a button's label may be, as WhatsApp has it. */
export const LONGEST_LABEL = 40;

const Row = z
  .object({
    ...FORM_COLUMNS,
    id: z.string(),
    version: z.int(),
    name: z.string().nullable(),
    revision: z.string(),
    status: z.enum(STATUSES),
    reason: z.string().nullable(),
    set_by: z.string().nullable(),
    set_at: z.string().nullable(),
  })
  .refine(numbersItsVariables, "its text and its params do not match");

export interface WordingText {
  readonly form: TemplateForm;
  readonly status: WordingStatus;
  readonly reason: string | null;
  /** Who gave these words, and when; null where they are the words before, carried over. */
  readonly set: { readonly by: string; readonly at: string } | null;
}

export interface Wording {
  readonly id: string;
  readonly version: number;
  readonly revision: string;
  readonly texts: Readonly<Partial<Record<ChatLanguage, WordingText>>>;
}

/** Every version of a message's new words, newest first. Throws on a row that cannot be read. */
export async function wordingsOf(db: D1Database, message: TemplateName): Promise<Wording[]> {
  const { results } = await db
    .prepare(
      `SELECT w.id, w.version, w.name, w.category, w.image_header, w.revision,
              t.language, t.body, t.takes, t.buttons, t.status, t.reason, t.set_by, t.set_at
       FROM message_wordings w JOIN message_wording_texts t ON t.wording_id = w.id
       WHERE w.message = ?1 ORDER BY w.version DESC`,
    )
    .bind(message)
    .all();
  const rows = results.map((result) => Row.parse(result));
  return [...Map.groupBy(rows, ({ id }) => id).entries()].flatMap(([id, texts]) =>
    texts.slice(0, 1).map(({ version, revision }) => ({
      id,
      version,
      revision,
      texts: Object.fromEntries(
        texts.map((row) => {
          const set = row.set_by === null || row.set_at === null ? null : { by: row.set_by, at: row.set_at };
          const form = formOf({ ...row, name: row.name ?? message });
          return [row.language, { form, status: row.status, reason: row.reason, set } satisfies WordingText];
        }),
      ),
    })),
  );
}

/** Whether WhatsApp has passed both languages: only then do clients get either. */
const hasPassed = ({ texts }: Wording): boolean => texts.en?.status === "passed" && texts.hi?.status === "passed";

const isOver = (text: WordingText | undefined): boolean => text?.status === "refused" || text?.status === "promotional";
/** Whether WhatsApp refused either language, or filed it as promotional, so these words will reach nobody. */
const hasEnded = ({ texts }: Wording): boolean => isOver(texts.en) || isOver(texts.hi);
const isDraft = ({ texts }: Wording): boolean => Object.values(texts).every(({ status }) => status === "draft");

/** Where a message's newest words stand as a whole: ours to approve, with WhatsApp, or refused by it. */
export const WORDING_STANDINGS = ["draft", "with_whatsapp", "refused"] as const;
export type WordingStanding = (typeof WORDING_STANDINGS)[number];

/** Where words stand by each language's status; null once WhatsApp has passed both, as they are the ones going out. */
export function standingBy(statuses: readonly WordingStatus[]): WordingStanding | null {
  if (statuses.some((status) => status === "refused" || status === "promotional")) return "refused";
  if (statuses.includes("draft")) return "draft";
  return statuses.length === 2 && statuses.every((status) => status === "passed") ? null : "with_whatsapp";
}

const Standing = z.object({ message: z.string(), status: z.enum(STATUSES) });

/** Where the newest words of each message stand; one with none, or whose newest go out now, is left out. */
export async function wordingStandings(db: D1Database): Promise<ReadonlyMap<string, WordingStanding>> {
  const { results } = await db
    .prepare(
      `SELECT w.message, t.status FROM message_wordings w JOIN message_wording_texts t ON t.wording_id = w.id
       WHERE w.version = (SELECT MAX(n.version) FROM message_wordings n WHERE n.message = w.message)`,
    )
    .all();
  const texts = Map.groupBy(
    results.map((result) => Standing.parse(result)),
    ({ message }) => message,
  );
  const standings = new Map<string, WordingStanding>();
  for (const [message, rows] of texts) {
    const standing = standingBy(rows.map(({ status }) => status));
    if (standing !== null) standings.set(message, standing);
  }
  return standings;
}

type Forms = Readonly<Record<ChatLanguage, TemplateForm | null>>;

export interface MessageWords {
  /** What clients get now; no Hindi where the message goes in English alone. */
  readonly going: Forms;
  /** The newest words while they are not the ones going out. */
  readonly next: Wording | null;
  readonly newestVersion: number;
}

/** What a message says now, and the words that are to take over. */
export async function messageWords(db: D1Database, message: TemplateName): Promise<MessageWords> {
  const [wordings, before] = await Promise.all([wordingsOf(db, message), templateBefore(db, message)]);
  const inForce = wordings.find(hasPassed);
  const [newest] = wordings;
  return {
    going:
      inForce === undefined ? before.forms : { en: inForce.texts.en?.form ?? null, hi: inForce.texts.hi?.form ?? null },
    next: newest === undefined || newest === inForce ? null : newest,
    newestVersion: newest?.version ?? 0,
  };
}

/** A text as ops write it: its variables by the message's own params, "{{5}}", as the code's texts have them. */
export const inParams = ({ body, takes }: Pick<TemplateForm, "body" | "takes">): string =>
  body.replace(/\{\{(\d+)\}\}/g, (_match, position: string) => `{{${String(takes[Number(position) - 1])}}}`);

/** A stop button is the law's, and the chat reads a reply by its label. */
export const labelIsLocked = ({ kind }: ApprovedButton): boolean => kind === "stop" || kind === "reply";
const labelOf = (button: ApprovedButton): string => ("label" in button ? button.label : "");

type WordingRefusal = WordRefusal | "button_locked" | "button_length";

/** The buttons with the labels given them, in order; or why they may not have them. */
function relabelled(buttons: readonly ApprovedButton[], labels: readonly string[]): ApprovedButton[] | WordingRefusal {
  if (labels.length !== buttons.length) return "button_locked";
  if (buttons.some((button, index) => labelIsLocked(button) && labels[index] !== labelOf(button)))
    return "button_locked";
  if (labels.some((label) => label.trim() === "" || label.length > LONGEST_LABEL)) return "button_length";
  for (const [index, button] of buttons.entries()) {
    const refused = labelIsLocked(button)
      ? null
      : wordRefusal(labels[index] ?? "", labelOf(button), "site", LONGEST_LABEL);
    if (refused !== null) return refused;
  }
  return buttons.map((button, index) =>
    "label" in button ? { ...button, label: labels[index] ?? button.label } : button,
  );
}

export interface WordsGiven {
  readonly message: TemplateName;
  readonly language: ChatLanguage;
  readonly text: string;
  /** Every button's label in order, the locked ones as they are. */
  readonly labels: readonly string[];
  /** The revision of the words they were written over; null where there were none but those going out. */
  readonly revision: string | null;
}

export type WordsSet = { readonly outcome: "set" | "conflict" | "with_whatsapp" | WordingRefusal };

const saidBy = (form: TemplateForm | null): string =>
  form === null ? "" : [inParams(form), ...form.buttons.map(labelOf)].join("\n");
const sameWords = (one: TemplateForm | null, other: TemplateForm | null): boolean => saidBy(one) === saidBy(other);

/** Gives a message new words in one language: into the draft there is, else as the next version. */
export async function setWording(db: D1Database, given: WordsGiven, written: Written): Promise<WordsSet> {
  const { message, language } = given;
  const { going, next, newestVersion } = await messageWords(db, message);
  if ((next?.revision ?? null) !== given.revision) return { outcome: "conflict" };
  if (next !== null && !isDraft(next) && !hasEnded(next)) return { outcome: "with_whatsapp" };
  const from: Forms = next === null ? going : { en: next.texts.en?.form ?? null, hi: next.texts.hi?.form ?? null };
  // A message with no Hindi yet has its English's buttons and picture.
  const base = from[language] ?? going[language] ?? going.en;
  if (base === null) return { outcome: "conflict" };

  const text = given.text.trim();
  const refused = wordRefusal(text, inParams(going[language] ?? base), "message", LONGEST_MESSAGE);
  if (refused !== null) return { outcome: refused };
  const buttons = relabelled(base.buttons, given.labels);
  if (typeof buttons === "string") return { outcome: buttons };
  const form: TemplateForm = { ...base, language, ...renumbered(text), buttons };
  if (sameWords(from[language], form)) return { outcome: "set" };

  const forms: Forms = { ...from, [language]: form };
  const batch = { db, given, written, next, revision: crypto.randomUUID() };
  if (sameWords(forms.en, going.en) && sameWords(forms.hi, going.hi)) {
    // Back at the words going out: there are no new ones.
    return next === null ? { outcome: "set" } : letGo({ ...batch, next });
  }
  return next !== null && isDraft(next)
    ? intoDraft({ ...batch, next }, form)
    : asNext(batch, { forms, version: newestVersion + 1 });
}

interface Batch {
  readonly db: D1Database;
  readonly given: Pick<WordsGiven, "message" | "language">;
  readonly written: Written;
  readonly next: Wording | null;
  /** The revision this write makes. */
  readonly revision: string;
}

const textValues = ({ body, takes, buttons }: TemplateForm) => [body, JSON.stringify(takes), JSON.stringify(buttons)];

/** The entry for a write that held: `condition`'s placeholder, ?10, is `bind`. */
const audited = ({ db, given, written }: Batch, condition: string, bind: string): D1PreparedStatement =>
  auditStatementWhen(
    db,
    opsEntry(written, "message_words.set", { kind: "message_words", id: given.message }, { language: given.language }),
    written.now,
    { sql: condition, binds: [bind] },
  );
const REVISED = "EXISTS (SELECT 1 FROM message_wordings WHERE revision = ?10)";

async function held(db: D1Database, statements: D1PreparedStatement[]): Promise<WordsSet> {
  const [first] = await db.batch(statements);
  return { outcome: first?.meta.changes === 0 ? "conflict" : "set" };
}

const intoDraft = (batch: Batch & { readonly next: Wording }, form: TemplateForm): Promise<WordsSet> => {
  const { db, next, written, revision } = batch;
  return held(db, [
    db
      .prepare("UPDATE message_wordings SET revision = ?1 WHERE id = ?2 AND revision = ?3 AND approved_at IS NULL")
      .bind(revision, next.id, next.revision),
    db
      .prepare(
        `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, set_by, set_at, status)
         SELECT w.id, ?2, ?3, ?4, ?5, ?6, ?7, 'draft' FROM message_wordings w WHERE w.revision = ?1
         ON CONFLICT (wording_id, language) DO UPDATE SET body = excluded.body, takes = excluded.takes,
           buttons = excluded.buttons, set_by = excluded.set_by, set_at = excluded.set_at`,
      )
      .bind(revision, form.language, ...textValues(form), written.actor.id, written.now.toISOString()),
    audited(batch, REVISED, revision),
  ]);
};

/** The next version, of the words given in one language and, in the other, those before; none where someone was first. */
function asNext(
  batch: Batch,
  { forms, version }: { readonly forms: Forms; readonly version: number },
): Promise<WordsSet> {
  const { db, given, written, next, revision } = batch;
  const id = crypto.randomUUID();
  const at = written.now.toISOString();
  const texts = [forms.en, forms.hi].filter((form) => form !== null);
  const [form] = texts;
  return held(db, [
    db
      .prepare(
        `INSERT INTO message_wordings (id, message, version, category, image_header, revision, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT (message, version) DO NOTHING`,
      )
      .bind(id, given.message, version, form?.category ?? "utility", form?.imageHeader === true ? 1 : 0, revision, at),
    ...texts.map((each) => {
      const before = next?.texts[each.language]?.set ?? null;
      const set = each.language === given.language ? { by: written.actor.id, at } : before;
      return db
        .prepare(
          `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, set_by, set_at, status)
           SELECT id, ?2, ?3, ?4, ?5, ?6, ?7, 'draft' FROM message_wordings WHERE revision = ?1`,
        )
        .bind(revision, each.language, ...textValues(each), set?.by ?? null, set?.at ?? null);
    }),
    audited(batch, REVISED, revision),
  ]);
}

/** Lets new words go that WhatsApp does not have. */
const letGo = (batch: Batch & { readonly next: Wording }): Promise<WordsSet> => {
  const { db, next } = batch;
  const ours = "(SELECT id FROM message_wordings WHERE id = ?1 AND revision = ?2)";
  return held(db, [
    db.prepare(`DELETE FROM message_wording_texts WHERE wording_id IN ${ours}`).bind(next.id, next.revision),
    audited(batch, REVISED, next.revision),
    db.prepare("DELETE FROM message_wordings WHERE id = ?1 AND revision = ?2").bind(next.id, next.revision),
  ]);
};

export type WordingApproved = { readonly outcome: "approved" | "conflict" | "nothing_new" | "language_missing" };

/**
 * Approves a message's new words, both languages at once, under a name of their own at WhatsApp. Its end is random:
 * staging and production may share a number, and must not take each other's answers.
 */
export async function approveWording(
  db: D1Database,
  { message, revision }: { readonly message: TemplateName; readonly revision: string },
  written: Written,
): Promise<WordingApproved> {
  const { next } = await messageWords(db, message);
  if (next === null) return { outcome: "nothing_new" };
  if (next.revision !== revision || !isDraft(next)) return { outcome: "conflict" };
  if (next.texts.en === undefined || next.texts.hi === undefined) return { outcome: "language_missing" };
  const name = `${message}_w${String(next.version)}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const at = written.now.toISOString();
  const [approved] = await db.batch([
    db
      .prepare(
        `UPDATE message_wordings SET name = ?1, approved_by = ?2, approved_at = ?3, revision = ?4
         WHERE id = ?5 AND revision = ?6 AND approved_at IS NULL`,
      )
      .bind(name, written.actor.id, at, crypto.randomUUID(), next.id, revision),
    db
      .prepare(
        `UPDATE message_wording_texts SET status = 'approved'
         WHERE wording_id = (SELECT id FROM message_wordings WHERE name = ?1)`,
      )
      .bind(name),
    auditStatementWhen(
      db,
      opsEntry(written, "message_words.approve", { kind: "message_words", id: message }, { version: next.version }),
      written.now,
      { sql: "EXISTS (SELECT 1 FROM message_wordings WHERE name = ?10)", binds: [name] },
    ),
  ]);
  return { outcome: approved?.meta.changes === 1 ? "approved" : "conflict" };
}
