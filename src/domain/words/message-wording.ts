// The words the Words page set for the after-hours reply (src/domain/care/after-hours.ts). Apart from ./words.ts, whose
// list the console reads whole, so a reply reads only the line it needs.

import type { TemplateName } from "../../config/message-templates.ts";

/** The words set for a message; undefined while it is in the code's. */
export async function messageWording(db: D1Database, template: TemplateName): Promise<string | undefined> {
  const newest = await db
    .prepare("SELECT text FROM word_versions WHERE key = ?1 ORDER BY set_at DESC, rowid DESC LIMIT 1")
    .bind(`message:${template}`)
    .first<{ text: string | null }>();
  return newest?.text ?? undefined;
}
