// The words ops give a flow's message (docs/decisions/0441-new-wording-goes-to-whatsapp.md), read: a version at a time,
// in English and in Hindi, and what clients get meanwhile. ./wording-edits.ts writes and approves them, and
// ./wordings-at-whatsapp.ts takes them to WhatsApp from there.

import { z } from "zod";
import type { TemplateForm } from "../../config/approved-templates.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { FORM_COLUMNS, formOf, numbersItsVariables } from "./template-form.ts";
import { templateBefore } from "./template-rows.ts";

/**
 * Where a language of a version stands: ours to approve, approved, claimed to be sent with no answer yet, with WhatsApp,
 * passed by it, refused, or filed as promotional where we asked for utility.
 */
const STATUSES = ["draft", "approved", "asked", "with_whatsapp", "passed", "refused", "promotional"] as const;
export type WordingStatus = (typeof STATUSES)[number];

const Row = z
  .object({
    ...FORM_COLUMNS,
    id: z.string(),
    version: z.int(),
    name: z.string().nullable(),
    revision: z.string(),
    approved_by: z.string().nullable(),
    approved_at: z.string().nullable(),
    went_out_at: z.string().nullable(),
    status: z.enum(STATUSES),
    reason: z.string().nullable(),
    set_by: z.string().nullable(),
    set_at: z.string().nullable(),
  })
  .refine(numbersItsVariables, "its text and its params do not match");

/** Who did it, and when. */
export interface Did {
  readonly by: string;
  readonly at: string;
}
const didOf = (by: string | null, at: string | null): Did | null => (by === null || at === null ? null : { by, at });

export interface WordingText {
  readonly form: TemplateForm;
  readonly status: WordingStatus;
  readonly reason: string | null;
  /** Who gave these words; null where they are the words going out, carried over. */
  readonly set: Did | null;
}

export interface Wording {
  readonly id: string;
  readonly version: number;
  readonly revision: string;
  /** Who approved it; null until someone does, and again once the approval is taken back. */
  readonly approved: Did | null;
  /** When clients first got it; null where they never did. */
  readonly wentOutAt: string | null;
  readonly texts: Readonly<Partial<Record<ChatLanguage, WordingText>>>;
}

/** Every version of a message's new words, newest first. Throws on a row that cannot be read. */
export async function wordingsOf(db: D1Database, message: TemplateName): Promise<Wording[]> {
  const { results } = await db
    .prepare(
      `SELECT w.id, w.version, w.name, w.category, w.image_header, w.revision, w.approved_by, w.approved_at, w.went_out_at,
              t.language, t.body, t.takes, t.buttons, t.status, t.reason, t.set_by, t.set_at
       FROM message_wordings w JOIN message_wording_texts t ON t.wording_id = w.id
       WHERE w.message = ?1 ORDER BY w.version DESC`,
    )
    .bind(message)
    .all();
  const rows = results.map((result) => Row.parse(result));
  return [...Map.groupBy(rows, ({ id }) => id).entries()].flatMap(([id, texts]) =>
    texts.slice(0, 1).map((first) => ({
      id,
      version: first.version,
      revision: first.revision,
      approved: didOf(first.approved_by, first.approved_at),
      wentOutAt: first.went_out_at,
      texts: Object.fromEntries(
        texts.map((row) => {
          const form = formOf({ ...row, name: row.name ?? message });
          const set = didOf(row.set_by, row.set_at);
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
export const hasEnded = ({ texts }: Wording): boolean => isOver(texts.en) || isOver(texts.hi);
export const isDraft = ({ texts }: Wording): boolean => Object.values(texts).every(({ status }) => status === "draft");
/** Whether WhatsApp was sent neither language: these words may be changed, their approval taken back with it. */
export const isUnsent = ({ texts }: Wording): boolean =>
  Object.values(texts).every(({ status }) => status === "draft" || status === "approved");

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

export type Forms = Readonly<Record<ChatLanguage, TemplateForm | null>>;

export interface MessageWords {
  /** What clients get now; no Hindi where the message goes in English alone. */
  readonly going: Forms;
  /** Who approved the words going out; null where they are the code's. */
  readonly goingApproved: Did | null;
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
    goingApproved: inForce?.approved ?? null,
    next: newest === undefined || newest === inForce ? null : newest,
    newestVersion: newest?.version ?? 0,
  };
}
