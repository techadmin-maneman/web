// WhatsApp's templates as the migrations write them, and WhatsApp's answer about them changed for a test.

import { env } from "cloudflare:workers";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";

/** Marks a template's text in one language, or in both, as approved by WhatsApp or still waiting for it. */
export async function markTemplate(
  status: "approved" | "awaiting",
  name: TemplateName,
  language: ChatLanguage | null = null,
): Promise<void> {
  const { meta } = await env.DB.prepare(
    "UPDATE message_template_texts SET status = ?1 WHERE name = ?2 AND language = COALESCE(?3, language)",
  )
    .bind(status, name, language)
    .run();
  if (meta.changes === 0) throw new Error(`${name} has no text to mark`);
}

/** Takes the templates' tables away, so no row of theirs can be read. */
export async function dropTemplates(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DROP TABLE message_template_texts"),
    env.DB.prepare("DROP TABLE message_template_versions"),
  ]);
}
