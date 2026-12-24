// The words ops give a flow's message, written (docs/decisions/0442-new-wording-goes-to-whatsapp.md): a version begun
// from the words going out, checked, and approved once for both languages. Every write names the revision it was made
// on, so of two people at once one is refused.

import {
  hindiButtons,
  renumbered,
  STOP,
  type ApprovedButton,
  type TemplateForm,
} from "../../config/approved-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import {
  isOwnMessage,
  LONGEST_LABEL,
  LONGEST_MESSAGE,
  ownWordRefusal,
  withBookingLink,
  type OwnMessageId,
  type OwnWordRefusal,
  type WordedMessage,
} from "../../policy/own-messages.ts";
import { addsAddress, isWrittenIn, wordRefusal, type WordRefusal } from "../../policy/word-checks.ts";
import { auditStatementWhen, opsEntry, type AuditEntry, type Written } from "../platform/audit.ts";
import type { SentBy } from "./flow-messages.ts";
import { mayBeSaid, ownBase, type OwnWords } from "./own-words.ts";
import { inForceSql } from "./wording-in-force.ts";
import { idsOf, letGo } from "./wordings-let-go.ts";
import {
  hasEnded,
  isDraft,
  isUnsent,
  messageWords,
  standingOf,
  type Did,
  type Forms,
  type Wording,
} from "./wordings.ts";
import { areUntrue, type FlowInForce } from "./words-in-time.ts";

/** A text as ops write it: its variables by the message's own params, "{{5}}", as the code's texts have them. */
export const inParams = ({ body, takes }: Pick<TemplateForm, "body" | "takes">): string =>
  body.replace(/\{\{(\d+)\}\}/g, (_match, position: string) => `{{${String(takes[Number(position) - 1])}}}`);

/** A stop button is the law's, and the chat reads a reply by its label. */
export const labelIsLocked = ({ kind }: ApprovedButton): boolean => kind === "stop" || kind === "reply";
const labelOf = (button: ApprovedButton): string => ("label" in button ? button.label : "");

type Refusal = WordRefusal | "link" | "language";
/** What is wrong with a text, or, after "button_", with a button's label. */
export type WordingRefusal = OwnWordRefusal | "button_locked" | "button_stop" | `button_${Refusal}`;

/** The field a refusal names, "text.price" or "labels.length". */
export const fieldOf = (why: WordingRefusal): string =>
  why.startsWith("button_") ? why.replace("button_", "labels.") : `text.${why}`;

/**
 * What every line is held to; no address, UPI ID or phone number typed in, as a link of ours is a button's, or a detail;
 * and that it is in its language.
 */
function refusalOf(language: ChatLanguage, ...line: Parameters<typeof wordRefusal>): Refusal | null {
  const [text, before] = line;
  const refused = wordRefusal(...line);
  if (refused !== null) return refused;
  if (addsAddress(text, before)) return "link";
  return isWrittenIn(text, language) ? null : "language";
}

/** A label as it is read: its words alone, with no punctuation, spacing or characters nobody sees. */
const asRead = (label: string): string =>
  label
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const sameLabel = (one: string, other: string): boolean => asRead(one) === asRead(other);
/** Whether a label is the stop button's, in either language: on any other it would promise what that does not do. */
const saysStop = (label: string): boolean =>
  [STOP, ...hindiButtons([STOP])].some((button) => sameLabel(label, labelOf(button)));

/** The buttons with the labels given them, in order; or why they may not have them. */
function relabelled(
  buttons: readonly ApprovedButton[],
  labels: readonly string[],
  language: ChatLanguage,
): ApprovedButton[] | WordingRefusal {
  if (labels.length !== buttons.length) return "button_locked";
  if (buttons.some((button, index) => labelIsLocked(button) && labels[index] !== labelOf(button)))
    return "button_locked";
  if (labels.some((label) => label.trim() === "")) return "button_empty";
  if (labels.some((label) => label.length > LONGEST_LABEL)) return "button_length";
  if (buttons.some((button, index) => !labelIsLocked(button) && saysStop(labels[index] ?? ""))) return "button_stop";
  for (const [index, button] of buttons.entries()) {
    const refused = labelIsLocked(button)
      ? null
      : refusalOf(language, labels[index] ?? "", labelOf(button), "site", LONGEST_LABEL);
    if (refused !== null) return `button_${refused}`;
  }
  return buttons.map((button, index) =>
    "label" in button ? { ...button, label: labels[index] ?? button.label } : button,
  );
}

export interface WordsGiven {
  readonly message: WordedMessage;
  readonly language: ChatLanguage;
  readonly text: string;
  /** Every button's label in order, the locked ones as they are. */
  readonly labels: readonly string[];
  /** The revision of the words they were written over; null where there were none but those going out. */
  readonly revision: string | null;
  /** The revision of the words going out as they were read; null where those were the code's, or there were none. */
  readonly goingRevision: string | null;
  /** What sends it, for the log to name it by; null for one ops wrote that no flow has yet. */
  readonly sentBy: SentBy | null;
  /** What one ops wrote holds its words to; left out for the code's, and for a copy of one of those. */
  readonly own?: OwnWords;
}

/** `unreadable`: a row of the new words cannot be read, so they are given up before any others are begun. */
export type WordsSet = { readonly outcome: "set" | "conflict" | "with_whatsapp" | "unreadable" | WordingRefusal };

const saidBy = (form: TemplateForm | null): string =>
  form === null ? "" : [inParams(form), ...form.buttons.map(labelOf)].join("\n");
const sameWords = (one: TemplateForm | null, other: TemplateForm | null): boolean => saidBy(one) === saidBy(other);

/** What a message's first Hindi text begins from: the English's picture and buttons, with their Hindi labels. */
export const firstHindiOf = (english: TemplateForm | null): TemplateForm | null =>
  english === null ? null : { ...english, language: "hi", buttons: hindiButtons(english.buttons) };

/** The words given as they are kept, over the ones before them; or why they may not be. */
function formGiven(
  given: Pick<WordsGiven, "language" | "text" | "labels" | "own">,
  base: TemplateForm,
  before: TemplateForm,
): TemplateForm | WordingRefusal {
  const { language, own } = given;
  const text = given.text.trim();
  const refused =
    own === undefined
      ? refusalOf(language, text, inParams(before), "message", LONGEST_MESSAGE)
      : ownWordRefusal(text, { language, aboutVisit: own.aboutVisit, longest: LONGEST_MESSAGE });
  if (refused !== null) return refused;
  const buttons = relabelled(base.buttons, given.labels, language);
  if (typeof buttons === "string") return buttons;
  const kept = own === undefined ? text : withBookingLink(text, own.bookingPage);
  return { ...base, language, ...renumbered(kept), buttons };
}

/** The first words of a message ops wrote, in one language; or why they may not be. */
export function ownFormGiven(
  message: OwnMessageId,
  given: Pick<WordsGiven, "language" | "text" | "labels">,
  own: OwnWords,
): TemplateForm | WordingRefusal {
  const base = ownBase(message, own, given);
  return formGiven({ ...given, own }, base, base);
}

/**
 * Gives a message new words in one language: into the ones WhatsApp was not sent, which must then be approved again,
 * else as the next version. A first Hindi text saved empty is taken out.
 */
export async function setWording(db: D1Database, given: WordsGiven, written: Written): Promise<WordsSet> {
  const { message, language } = given;
  const { going, goingRevision, passedRevision, next, newestVersion } = await messageWords(db, message);
  if ((next?.revision ?? null) !== given.revision || goingRevision !== given.goingRevision)
    return { outcome: "conflict" };
  if (next?.isUnread === true) return { outcome: "unreadable" };
  const ended = next !== null && hasEnded(next);
  if (next !== null && !isUnsent(next) && !ended) return { outcome: "with_whatsapp" };
  const from: Forms = next === null ? going : { en: next.texts.en?.form ?? null, hi: next.texts.hi?.form ?? null };
  const base =
    given.own !== undefined && isOwnMessage(message)
      ? ownBase(message, given.own, given)
      : (from[language] ?? going[language] ?? firstHindiOf(going.en ?? from.en));
  if (base === null) return { outcome: "conflict" };

  const isTakenOut = language === "hi" && going.hi === null && from.hi !== null && given.text.trim() === "";
  const form = isTakenOut ? null : formGiven(given, base, going[language] ?? base);
  if (typeof form === "string") return { outcome: form };
  const forms: Forms = { ...from, [language]: form };
  // Back at the words going out: there are no new ones.
  if (sameWords(forms.en, going.en) && sameWords(forms.hi, going.hi))
    return next === null ? { outcome: "set" } : backToGoing({ db, given, written, passedRevision }, next);
  const isSame = sameWords(from[language], form);
  // Words that ended are never sent again as they were: the same ones begin a version, to be approved anew.
  if (isSame && !ended) return { outcome: "set" };

  const me: Did = { by: written.actor.id, at: written.now.toISOString() };
  const setBy = (each: ChatLanguage): Did | null => {
    if (sameWords(forms[each], going[each])) return null;
    return each === language && !isSame ? me : (next?.texts[each]?.set ?? null);
  };
  const batch = { db, given, written, next, passedRevision, setBy, revision: crypto.randomUUID() };
  return next !== null && !ended
    ? intoDraft({ ...batch, next }, form)
    : asNext(batch, { forms, version: newestVersion + 1 });
}

interface Batch {
  readonly db: D1Database;
  readonly given: Pick<WordsGiven, "message" | "language" | "sentBy">;
  readonly written: Written;
  readonly next: Wording | null;
  /** The newest words WhatsApp passed, as they were read: gone back from since, this write loses. */
  readonly passedRevision: string | null;
  /** Who gave a language the words this write leaves it with. */
  readonly setBy: (language: ChatLanguage) => Did | null;
  /** The revision this write makes. */
  readonly revision: string;
}

const textValues = ({ body, takes, buttons }: TemplateForm) => [body, JSON.stringify(takes), JSON.stringify(buttons)];

const setEntry = ({ message, sentBy, language }: Batch["given"], written: Written): AuditEntry =>
  opsEntry(
    written,
    "message_words.set",
    { kind: "message_words", id: message },
    {
      ...idsOf(sentBy),
      language,
    },
  );

/** The entry for a write that held: its revision is kept. */
const audited = ({ db, given, written, revision }: Batch): D1PreparedStatement =>
  auditStatementWhen(db, setEntry(given, written), written.now, {
    sql: "EXISTS (SELECT 1 FROM message_wordings WHERE revision = ?10)",
    binds: [revision],
  });

/** In SQL, whether a language of a version, its ID given as SQL, stands at one of these. */
const anyAt = (id: string, statuses: string): string =>
  `EXISTS (SELECT 1 FROM message_wording_texts s WHERE s.wording_id = ${id} AND s.status IN (${statuses}))`;
/** In SQL, whether the newest words of a message WhatsApp passed are still the ones of a revision, or still none. */
const stillPassed = (message: string, revision: string): string =>
  `(SELECT g.revision FROM message_wordings g WHERE g.id = ${inForceSql(message)}) IS ${revision}`;
const SENT = "'asked', 'with_whatsapp', 'passed'";
const ENDED = "'refused', 'promotional'";

async function held(db: D1Database, statements: D1PreparedStatement[]): Promise<WordsSet> {
  const [first] = await db.batch(statements);
  return { outcome: first?.meta.changes === 0 ? "conflict" : "set" };
}

/** Into the draft there is, a form of null taking its language out. */
const intoDraft = (batch: Batch & { readonly next: Wording }, form: TemplateForm | null): Promise<WordsSet> => {
  const { db, given, next, passedRevision, setBy, revision } = batch;
  const set = setBy(given.language);
  return held(db, [
    db
      .prepare(
        `UPDATE message_wordings SET revision = ?1, name = NULL, approved_by = NULL, approved_at = NULL
         WHERE id = ?2 AND revision = ?3 AND let_go_at IS NULL AND NOT ${anyAt("?2", `${SENT}, ${ENDED}`)}
           AND ${stillPassed("?4", "?5")}`,
      )
      .bind(revision, next.id, next.revision, given.message, passedRevision),
    db
      .prepare(
        `UPDATE message_wording_texts SET status = 'draft'
         WHERE wording_id = (SELECT id FROM message_wordings WHERE revision = ?1)`,
      )
      .bind(revision),
    form === null
      ? db
          .prepare(
            `DELETE FROM message_wording_texts
             WHERE wording_id = (SELECT id FROM message_wordings WHERE revision = ?1) AND language = ?2`,
          )
          .bind(revision, given.language)
      : db
          .prepare(
            `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, set_by, set_at, status)
             SELECT w.id, ?2, ?3, ?4, ?5, ?6, ?7, 'draft' FROM message_wordings w WHERE w.revision = ?1
             ON CONFLICT (wording_id, language) DO UPDATE SET body = excluded.body, takes = excluded.takes,
               buttons = excluded.buttons, set_by = excluded.set_by, set_at = excluded.set_at`,
          )
          .bind(revision, given.language, ...textValues(form), set?.by ?? null, set?.at ?? null),
    audited(batch),
  ]);
};

/**
 * What WhatsApp is to know a version by. Its end is random: staging and production may share a number, and must not take
 * each other's answers.
 */
const nameOf = (message: WordedMessage, version: number): string =>
  `${message}_w${String(version)}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

/** A version of a message's words as it is first written, and how it stands. */
interface Beginning {
  readonly message: WordedMessage;
  readonly version: number;
  readonly forms: Forms;
  readonly setBy: (language: ChatLanguage) => Did | null;
  readonly revision: string;
  readonly now: Date;
  /** The revision of the message ops wrote that this is written with: none is where someone was first. */
  readonly ownRevision?: string;
  /** What it was written over, as it was read: none is written where either changed since. */
  readonly over?: Pick<Batch, "next" | "passedRevision">;
  /** For words WhatsApp has passed already, the template it knows them as, and who approved them. */
  readonly passed?: { readonly as: string; readonly approved: Did | null };
}

/** The rows of a version, the first statement saying whether it was written: not where someone was first. */
export function versionStatements(db: D1Database, beginning: Beginning): D1PreparedStatement[] {
  const { message, version, forms, setBy, revision, now, ownRevision, over, passed } = beginning;
  const at = now.toISOString();
  const texts = [forms.en, forms.hi].filter((form) => form !== null);
  const [form] = texts;
  return [
    db
      .prepare(
        `INSERT INTO message_wordings (id, message, version, category, image_header, revision, created_at, name, sent_as,
           approved_by, approved_at, went_out_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?9, ?10, ?11, ?12, ?13
         WHERE (?8 IS NULL OR EXISTS (SELECT 1 FROM flow_messages o WHERE o.id = ?2 AND o.revision = ?8))
           AND (?14 = 0 OR (${stillPassed("?2", "?15")} AND (?16 IS NULL OR EXISTS (
             SELECT 1 FROM message_wordings b WHERE b.id = ?16 AND b.revision = ?17 AND b.let_go_at IS NULL))))
         ON CONFLICT (message, version) DO NOTHING`,
      )
      .bind(
        crypto.randomUUID(),
        message,
        version,
        form?.category ?? "utility",
        form?.imageHeader === true ? 1 : 0,
        revision,
        at,
        ownRevision ?? null,
        passed === undefined ? null : nameOf(message, version),
        passed?.as ?? null,
        passed?.approved?.by ?? null,
        passed?.approved?.at ?? null,
        passed === undefined ? null : at,
        over === undefined ? 0 : 1,
        over?.passedRevision ?? null,
        over?.next?.id ?? null,
        over?.next?.revision ?? null,
      ),
    ...texts.map((each) => {
      const set = setBy(each.language);
      const status = passed === undefined ? "draft" : "passed";
      return db
        .prepare(
          `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, set_by, set_at, status)
           SELECT id, ?2, ?3, ?4, ?5, ?6, ?7, ?8 FROM message_wordings WHERE revision = ?1`,
        )
        .bind(revision, each.language, ...textValues(each), set?.by ?? null, set?.at ?? null, status);
    }),
  ];
}

/** The next version, of the words given in one language and, in the other, those before; none where someone was first. */
function asNext(
  batch: Batch,
  { forms, version }: { readonly forms: Forms; readonly version: number },
): Promise<WordsSet> {
  const { db, given, written, setBy, revision } = batch;
  const { message } = given;
  const rows = versionStatements(db, { message, version, forms, setBy, revision, now: written.now, over: batch });
  return held(db, [...rows, audited(batch)]);
}

/** Lets new words go that an edit brought back to the ones going out, while WhatsApp does not have them. */
async function backToGoing(
  { db, given, written, passedRevision }: Pick<Batch, "db" | "given" | "written" | "passedRevision">,
  next: Wording,
): Promise<WordsSet> {
  const id = "message_wordings.id";
  const isLetGo = await letGo(db, {
    message: given.message,
    revision: next.revision,
    holds: `(NOT ${anyAt(id, SENT)} OR ${anyAt(id, ENDED)}) AND ${stillPassed("message_wordings.message", "?4")}`,
    binds: [passedRevision],
    entry: setEntry(given, written),
    now: written.now,
  });
  return { outcome: isLetGo ? "set" : "conflict" };
}

export type WordingApproved = {
  readonly outcome:
    | "approved"
    | "conflict"
    | "nothing_new"
    | "language_missing"
    | "buttons_differ"
    | "visit_day"
    | "untrue"
    | "unreadable";
};

interface ToApprove extends Pick<WordsGiven, "message" | "sentBy" | "own"> {
  readonly revision: string;
  /** The flows that send it now, whose waits its words may not deny. */
  readonly flows: readonly FlowInForce[];
}

/**
 * Approves a message's new words, both languages at once, under a name of their own at WhatsApp. Ones that never reached
 * it are approved again as the next version, as no name is sent twice.
 */
export async function approveWording(
  db: D1Database,
  { message, revision, sentBy, own, flows }: ToApprove,
  written: Written,
): Promise<WordingApproved> {
  const { next, passedRevision, newestVersion } = await messageWords(db, message);
  if (next === null) return { outcome: "nothing_new" };
  if (next.revision !== revision) return { outcome: "conflict" };
  if (next.isUnread) return { outcome: "unreadable" };
  const wasLost = standingOf(next) === "not_received";
  if (!isDraft(next) && !wasLost) return { outcome: "conflict" };
  const { texts } = next;
  if (texts.en === undefined || texts.hi === undefined) return { outcome: "language_missing" };
  const forms = { en: texts.en.form, hi: texts.hi.form };
  if (forms.en.buttons.length !== forms.hi.buttons.length) return { outcome: "buttons_differ" };
  if (!mayBeSaid(forms, own)) return { outcome: "visit_day" };
  if (areUntrue(forms, message, flows)) return { outcome: "untrue" };
  const version = wasLost ? newestVersion + 1 : next.version;
  const toApprove = wasLost ? crypto.randomUUID() : revision;
  const begun = wasLost
    ? versionStatements(db, {
        message,
        version,
        forms,
        setBy: (language) => texts[language]?.set ?? null,
        revision: toApprove,
        now: written.now,
        over: { next, passedRevision },
      })
    : [];
  const name = nameOf(message, version);
  const at = written.now.toISOString();
  const results = await db.batch([
    ...begun,
    db
      .prepare(
        `UPDATE message_wordings SET name = ?1, approved_by = ?2, approved_at = ?3, revision = ?4
         WHERE message = ?5 AND revision = ?6 AND approved_at IS NULL`,
      )
      .bind(name, written.actor.id, at, crypto.randomUUID(), message, toApprove),
    db
      .prepare(
        `UPDATE message_wording_texts SET status = 'approved'
         WHERE wording_id = (SELECT id FROM message_wordings WHERE name = ?1)`,
      )
      .bind(name),
    auditStatementWhen(
      db,
      opsEntry(
        written,
        "message_words.approve",
        { kind: "message_words", id: message },
        {
          ...idsOf(sentBy),
          version,
        },
      ),
      written.now,
      { sql: "EXISTS (SELECT 1 FROM message_wordings WHERE name = ?10)", binds: [name] },
    ),
  ]);
  return { outcome: results[begun.length]?.meta.changes === 1 ? "approved" : "conflict" };
}
