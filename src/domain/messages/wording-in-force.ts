// The new words a message goes out in (docs/decisions/0442-new-wording-goes-to-whatsapp.md): its newest version WhatsApp
// has passed in both languages, read for each message sent (./template-rows.ts).

import { z } from "zod";
import type { TemplateForm } from "../../config/approved-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import type { WordedMessage } from "../../policy/own-messages.ts";
import { FORM_COLUMNS, formOf, issueOf, numbersItsVariables } from "./template-form.ts";

/** In SQL, what WhatsApp knows a version by: the template it was copied with, where it was, else its own name. */
export const sentAsSql = (version: string): string => `COALESCE(${version}.sent_as, ${version}.name)`;

/** In SQL, whether WhatsApp has passed both languages of the version whose ID is `id`. */
export const passedSql = (id: string): string =>
  `(SELECT COUNT(*) FROM message_wording_texts p WHERE p.wording_id = ${id} AND p.status = 'passed') = 2`;

/** In SQL, whether a message, given as SQL, has new words going out: words let go never do. */
export const hasWordsSql = (message: string): string =>
  `EXISTS (SELECT 1 FROM message_wordings v
           WHERE v.message = ${message} AND v.let_go_at IS NULL AND ${passedSql("v.id")})`;

/** In SQL, the ID of the version a message, given as SQL, goes out in. */
export const inForceSql = (message: string): string =>
  `(SELECT v.id FROM message_wordings v WHERE v.message = ${message} AND v.let_go_at IS NULL AND ${passedSql("v.id")}
    ORDER BY v.version DESC LIMIT 1)`;

const Row = z
  .object({ ...FORM_COLUMNS, name: z.string() })
  .refine(numbersItsVariables, "its text and its params do not match");

/** Reads the words in force of each message, a row a language; none for one that has none of ops'. */
export const wordsStatement = (db: D1Database, messages: readonly WordedMessage[]): D1PreparedStatement =>
  db
    .prepare(
      `SELECT w.message, ${sentAsSql("w")} AS name, w.category, w.image_header, t.language, t.body, t.takes, t.buttons
       FROM json_each(?1) m
       JOIN message_wordings w ON w.id = ${inForceSql("m.value")}
       JOIN message_wording_texts t ON t.wording_id = w.id`,
    )
    .bind(JSON.stringify(messages));

export type WordedForms = Readonly<Record<ChatLanguage, TemplateForm>>;

/** The words in both languages; null where there are no rows of them, or in a sentence what is wrong with those. */
export function wordedForms(results: readonly unknown[]): WordedForms | string | null {
  if (results.length === 0) return null;
  const forms: Partial<Record<ChatLanguage, TemplateForm>> = {};
  for (const result of results) {
    const row = Row.safeParse(result);
    if (!row.success) return `a row of its new words is broken (${issueOf(row.error)})`;
    forms[row.data.language] = formOf(row.data);
  }
  const { en, hi } = forms;
  return en === undefined || hi === undefined ? "its new words are missing a language" : { en, hi };
}
