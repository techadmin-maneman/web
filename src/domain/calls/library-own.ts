// Keeping the library's own item, "Mane Man", as the site, the areas and Settings now read
// (docs/decisions/0454-the-call-library.md). Every few minutes it is made again, and a new version kept where it
// changed. One that can't be made, or that holds a price, is not kept: the last good one stays in use, and Growth hear.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import { isTransientD1Error } from "../../lib/d1-errors.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { OWN_ITEM, wordsOnly } from "../../policy/library.ts";
import { holdsPrice } from "../../policy/price-figures.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { partText, siteNow, siteParts } from "./library-site.ts";

const OWN_ITEM_ALERT = "library_not_made";

interface Making {
  readonly inputs: OpsInputs;
  readonly now: Date;
  readonly alertOnce: AlertOnce;
  readonly resolveAlert: ResolveAlert;
}

/** The text as it now reads, or what Growth are told of why there is none; a price is told by its part's title alone. */
async function made(
  db: D1Database,
  { inputs, now }: Making,
): Promise<{ readonly text: string } | { readonly wrong: string }> {
  try {
    const parts = siteParts(...(await siteNow(db, inputs, now)));
    const priced = parts.find((part) => holdsPrice(partText(part)));
    if (priced !== undefined) return { wrong: ALERT_WORDS.library_price({ part: priced.title }) };
    return { text: parts.map(partText).join("\n\n") };
  } catch (error) {
    // The database busy for a moment is the next run's to try again.
    if (isTransientD1Error(error)) throw error;
    return { wrong: ALERT_WORDS.library_not_made() };
  }
}

/** Makes the item again: "kept" a new version, "same" where nothing changed, "refused" where the last one stays. */
export async function keepOwnItem(db: D1Database, making: Making): Promise<"kept" | "same" | "refused"> {
  const { now } = making;
  const site = await made(db, making);
  if ("wrong" in site) {
    await making.alertOnce({ key: OWN_ITEM_ALERT, message: site.wrong, link: "/settings/words" });
    return "refused";
  }
  await making.resolveAlert(OWN_ITEM_ALERT);
  const at = now.toISOString();
  const held = await db
    .prepare(
      `SELECT i.revision, i.checked_at, v.text FROM library_items i
       LEFT JOIN library_versions v ON v.item_id = i.id AND v.replaced_at IS NULL WHERE i.id = ?1`,
    )
    .bind(OWN_ITEM)
    .first<{ revision: string; checked_at: string; text: string | null }>();
  if (held === null) throw new Error("the library's own item is not there");
  if (held.text === site.text) {
    // Once a day is enough to say it was looked at.
    if (indiaDate(new Date(held.checked_at)) !== indiaDate(now)) {
      await db.prepare("UPDATE library_items SET checked_at = ?2 WHERE id = ?1").bind(OWN_ITEM, at).run();
    }
    return "same";
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${OWN_ITEM}:${wordsOnly(site.text)}`));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const revision = crypto.randomUUID();
  const [kept] = await db.batch([
    db
      .prepare("UPDATE library_items SET revision = ?3, checked_at = ?4 WHERE id = ?1 AND revision = ?2")
      .bind(OWN_ITEM, held.revision, revision, at),
    db
      .prepare(
        `UPDATE library_versions SET replaced_at = ?3 WHERE item_id = ?1 AND replaced_at IS NULL
         AND EXISTS (SELECT 1 FROM library_items WHERE id = ?1 AND revision = ?2)`,
      )
      .bind(OWN_ITEM, revision, at),
    db
      .prepare(
        `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at)
         SELECT ?3, id, (SELECT COALESCE(MAX(version), 0) + 1 FROM library_versions WHERE item_id = ?1), role, ?4, ?5, ?6
         FROM library_items WHERE id = ?1 AND revision = ?2`,
      )
      .bind(OWN_ITEM, revision, crypto.randomUUID(), site.text, hash, at),
  ]);
  return kept?.meta.changes === 1 ? "kept" : "same";
}
