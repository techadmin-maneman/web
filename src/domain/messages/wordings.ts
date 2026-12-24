// The words ops give a flow's message (docs/decisions/0442-new-wording-goes-to-whatsapp.md), read: a version at a time,
// in English and in Hindi, and what clients get meanwhile. ./wording-edits.ts writes and approves them, and
// ./wordings-at-whatsapp.ts takes them to WhatsApp from there.

import { z } from "zod";
import type { TemplateForm } from "../../config/approved-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { isOwnMessage, type WordedMessage } from "../../policy/own-messages.ts";
import type { WordingStanding } from "../../policy/wording-standings.ts";
import { FORM_COLUMNS, formOf, numbersItsVariables } from "./template-form.ts";
import { templateBefore } from "./template-rows.ts";
import { passedSql, sentAsSql } from "./wording-in-force.ts";

/**
 * Where a language of a version stands: ours to approve, approved, claimed to be sent with no answer yet, with WhatsApp,
 * passed by it, refused, or filed as promotional where we asked for utility.
 */
const STATUSES = ["draft", "approved", "asked", "with_whatsapp", "passed", "refused", "promotional"] as const;
export type WordingStatus = (typeof STATUSES)[number];

/** What a version is without its words, which its columns' own rules in the database keep readable. */
const Version = z.object({
  id: z.string(),
  message: z.string(),
  version: z.int(),
  name: z.string().nullable(),
  revision: z.string(),
  approved_by: z.string().nullable(),
  approved_at: z.string().nullable(),
  went_out_at: z.string().nullable(),
  let_go_at: z.string().nullable(),
  is_passed: z.int(),
});

const Text = z
  .object({
    ...FORM_COLUMNS,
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
  /** Whether ops let these words go: they are no longer new ones, and never go out again. */
  readonly isLetGo: boolean;
  /** Whether WhatsApp has passed both languages: only then do clients get either. */
  readonly isPassed: boolean;
  /** Whether a row of it cannot be read: `texts` is then empty, and all there is to do with it is give it up. */
  readonly isUnread: boolean;
  readonly texts: Readonly<Partial<Record<ChatLanguage, WordingText>>>;
}

/** In SQL, what a version of a message's words is read from, a row a language. */
const READ = `SELECT w.id, w.message, w.version, ${sentAsSql("w")} AS name, w.category, w.image_header, w.revision, w.approved_by,
    w.approved_at, w.went_out_at, w.let_go_at, ${passedSql("w.id")} AS is_passed,
    t.language, t.body, t.takes, t.buttons, t.status, t.reason, t.set_by, t.set_at
  FROM message_wordings w JOIN message_wording_texts t ON t.wording_id = w.id`;

/** A version by its rows, one a language. */
function wordingOf(version: z.infer<typeof Version>, rows: readonly unknown[]): Wording {
  const texts = rows.map((row) => Text.safeParse(row));
  const isUnread = texts.some(({ success }) => !success);
  return {
    id: version.id,
    version: version.version,
    revision: version.revision,
    approved: didOf(version.approved_by, version.approved_at),
    wentOutAt: version.went_out_at,
    isLetGo: version.let_go_at !== null,
    isPassed: version.is_passed === 1,
    isUnread,
    texts: Object.fromEntries(
      texts.flatMap(({ data }) => {
        if (data === undefined || isUnread) return [];
        const form = formOf({ ...data, name: version.name ?? version.message });
        const set = didOf(data.set_by, data.set_at);
        const text: WordingText = { form, status: data.status, reason: data.reason, set };
        return [[data.language, text]];
      }),
    ),
  };
}

const wordingsIn = (results: readonly unknown[]): (Wording & { readonly message: string })[] =>
  [...Map.groupBy(results, (row) => Version.parse(row).id).values()].map((rows) => {
    const version = Version.parse(rows[0]);
    return { ...wordingOf(version, rows), message: version.message };
  });

/** Every version of a message's new words, newest first. */
export async function wordingsOf(db: D1Database, message: WordedMessage): Promise<Wording[]> {
  const { results } = await db.prepare(`${READ} WHERE w.message = ?1 ORDER BY w.version DESC`).bind(message).all();
  return wordingsIn(results);
}

const isOver = (text: Stands | undefined): boolean => text?.status === "refused" || text?.status === "promotional";
/** Whether WhatsApp refused either language, or filed it as promotional, so these words will reach nobody. */
export const hasEnded = ({ texts }: Wording): boolean => isOver(texts.en) || isOver(texts.hi);
export const isDraft = ({ texts, isUnread }: Wording): boolean =>
  !isUnread && Object.values(texts).every(({ status }) => status === "draft");
/** Whether WhatsApp was sent neither language: these words may be changed, their approval taken back with it. */
export const isUnsent = ({ texts, isUnread }: Wording): boolean =>
  !isUnread && Object.values(texts).every(({ status }) => status === "draft" || status === "approved");

/** The reason kept for a text that never reached WhatsApp, and stands as refused. */
export const NOT_RECEIVED = "NOT_RECEIVED";
type Stands = Pick<WordingText, "status" | "reason">;
export const neverReached = ({ status, reason }: Stands): boolean => status === "refused" && reason === NOT_RECEIVED;

/** Where words stand by each language of them; null once WhatsApp has passed both, as they are the ones going out. */
export function standingOf(wording: Wording): WordingStanding | null {
  if (wording.isUnread) return "unreadable";
  const texts = Object.values(wording.texts);
  const over = texts.filter(isOver);
  if (over.length > 0) return over.every(neverReached) ? "not_received" : "refused";
  const statuses = texts.map(({ status }) => status);
  if (statuses.includes("draft")) return "draft";
  if (statuses.every((status) => status === "approved")) return "approved";
  return wording.isPassed ? null : "with_whatsapp";
}

/** Where the newest words of each message stand; one with none, or whose newest go out now, is left out. */
export async function wordingStandings(db: D1Database): Promise<ReadonlyMap<string, WordingStanding>> {
  const { results } = await db
    .prepare(
      `${READ} WHERE w.version = (SELECT MAX(n.version) FROM message_wordings n
                                  WHERE n.message = w.message AND n.let_go_at IS NULL)`,
    )
    .all();
  const standings = new Map<string, WordingStanding>();
  for (const wording of wordingsIn(results)) {
    const standing = standingOf(wording);
    if (standing !== null) standings.set(wording.message, standing);
  }
  return standings;
}

export type Forms = Readonly<Record<ChatLanguage, TemplateForm | null>>;

export interface MessageWords {
  /** What clients get now: no Hindi where it goes in English alone, and neither for one ops wrote and WhatsApp has not passed. */
  readonly going: Forms;
  /** Who approved the words going out; null where they are the code's. */
  readonly goingApproved: Did | null;
  /** The revision of the words going out, which going back from them names; null where they are the code's. */
  readonly goingRevision: string | null;
  /** The same, but for words WhatsApp passed that cannot be read too, which a write holds to. */
  readonly passedRevision: string | null;
  /** What going back from the words going out leaves; null for none, as before the first words of a message ops wrote. */
  readonly before: Forms | null;
  /** The newest words not let go, while they are not the ones going out: ones that cannot be read never are. */
  readonly next: Wording | null;
  /**
   * The words going out, then each that did before them, down to the code's, which a message ops wrote has none of:
   * going back brings the second.
   */
  readonly history: readonly { readonly forms: Forms; readonly approved: Did | null }[];
  /** The last number a version was given, let go or not. */
  readonly newestVersion: number;
}

/** What a message said before ops gave it words: one they wrote had none. */
const formsBefore = async (db: D1Database, message: WordedMessage): Promise<Forms> =>
  isOwnMessage(message) ? { en: null, hi: null } : (await templateBefore(db, message)).forms;

const formsIn = ({ texts }: Wording): Forms => ({ en: texts.en?.form ?? null, hi: texts.hi?.form ?? null });

/** What a message says now, and the words that are to take over. */
export async function messageWords(db: D1Database, message: WordedMessage): Promise<MessageWords> {
  const [wordings, first] = await Promise.all([wordingsOf(db, message), formsBefore(db, message)]);
  const [newest] = wordings.filter(({ isLetGo }) => !isLetGo);
  const passed = wordings.filter(({ isLetGo, isPassed }) => isPassed && !isLetGo);
  // A send falls back past every version of ops' own, not to the one before, where it cannot read the newest.
  const firstUnread = passed.findIndex(({ isUnread }) => isUnread);
  const readable = firstUnread === -1 ? passed : passed.slice(0, firstUnread);
  const [inForce] = readable;
  const history = [
    ...readable.map((wording) => ({ forms: formsIn(wording), approved: wording.approved })),
    ...(isOwnMessage(message) ? [] : [{ forms: first, approved: null }]),
  ];
  return {
    going: inForce === undefined ? first : formsIn(inForce),
    history,
    goingApproved: inForce?.approved ?? null,
    goingRevision: inForce?.revision ?? null,
    passedRevision: passed[0]?.revision ?? null,
    before: inForce === undefined ? null : (history[1]?.forms ?? null),
    next: newest === undefined || newest === inForce ? null : newest,
    newestVersion: wordings[0]?.version ?? 0,
  };
}
