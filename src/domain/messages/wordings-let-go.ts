// Words ops let go (docs/decisions/0442-new-wording-goes-to-whatsapp.md): new ones given up, whatever WhatsApp has done
// with them, or the ones going out left for those before. Words let go never go out again, whatever WhatsApp answers
// later. The rows stay: clients may have had them, and no version's number is given twice.

import { isOwnMessage, type WordedMessage } from "../../policy/own-messages.ts";
import { auditStatementWhen, opsEntry, type AuditEntry, type Written } from "../platform/audit.ts";
import type { SentBy } from "./flow-messages.ts";
import { mayBeSaid, type OwnWords } from "./own-words.ts";
import { inForceSql, passedSql } from "./wording-in-force.ts";
import { messageWords } from "./wordings.ts";
import { areUntrue, type FlowInForce } from "./words-in-time.ts";

/** What letting a version go is held to as it is written, and what the log keeps of it. */
interface LettingGo {
  readonly message: WordedMessage;
  /** The version as it was read: someone else's change since makes this one lose. */
  readonly revision: string;
  /** What else must still hold, in SQL on `message_wordings`. */
  readonly holds: string;
  /** What `holds` binds, from ?4. */
  readonly binds?: readonly (string | null)[];
  /** Whether newer ones we approved go too, that WhatsApp could still pass; else it holds only where none are newer. */
  readonly withNewer?: boolean;
  readonly entry: AuditEntry;
  readonly now: Date;
}

/**
 * Lets a version go, and with it every one before it that WhatsApp has not passed, or the last of those would be the new
 * one again. Says whether it did.
 */
export async function letGo(
  db: D1Database,
  { message, revision, holds, binds = [], withNewer = false, entry, now }: LettingGo,
): Promise<boolean> {
  const made = crypto.randomUUID();
  const isNewer = `message_wordings.approved_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM message_wording_texts o
    WHERE o.wording_id = message_wordings.id AND o.status IN ('refused', 'promotional'))`;
  const isNewest = `NOT EXISTS (SELECT 1 FROM message_wordings n WHERE n.message = message_wordings.message
    AND n.version > message_wordings.version AND n.let_go_at IS NULL)`;
  const at = now.toISOString();
  const [first] = await db.batch([
    db
      .prepare(
        `UPDATE message_wordings SET let_go_at = ?1, revision = ?2
         WHERE revision = ?3 AND let_go_at IS NULL AND ${holds} AND ${withNewer ? "TRUE" : isNewest}`,
      )
      .bind(at, made, revision, ...binds),
    db
      .prepare(
        `UPDATE message_wordings SET let_go_at = ?1
         WHERE message = ?2 AND let_go_at IS NULL AND NOT ${passedSql("message_wordings.id")}
           AND EXISTS (SELECT 1 FROM message_wordings n WHERE n.revision = ?3
             AND (message_wordings.version < n.version OR ${withNewer ? isNewer : "FALSE"}))`,
      )
      .bind(at, message, made),
    auditStatementWhen(db, entry, now, {
      sql: "EXISTS (SELECT 1 FROM message_wordings WHERE revision = ?10)",
      binds: [made],
    }),
  ]);
  return first?.meta.changes === 1;
}

interface Named {
  readonly message: WordedMessage;
  readonly revision: string;
  readonly sentBy: SentBy | null;
}
/** `only_ones`: a message ops wrote has no words but these, and would be left with none. */
export type WordsLetGo = { readonly outcome: "let_go" | "conflict" | "only_ones" | "visit_day" | "untrue" };

/** What the log names a message by: the flow and the step that send it, where one does. */
export const idsOf = (sentBy: SentBy | null): Readonly<Record<string, string>> =>
  sentBy === null ? {} : { flow: sentBy.flow, step: sentBy.step };

const entryOf = (
  { message, sentBy }: Named,
  action: "message_words.give_up" | "message_words.go_back",
  written: Written,
): AuditEntry => opsEntry(written, action, { kind: "message_words", id: message }, idsOf(sentBy));

/** Gives up a message's new words at any time, WhatsApp having them included; not once it has passed them meanwhile. */
export async function giveUpWording(db: D1Database, named: Named, written: Written): Promise<WordsLetGo> {
  const { going, next } = await messageWords(db, named.message);
  if (next?.revision !== named.revision) return { outcome: "conflict" };
  if (isOwnMessage(named.message) && going.en === null && !next.isUnread) return { outcome: "only_ones" };
  // Ones that cannot be read are given up even where WhatsApp passed them: no client gets them.
  const holds = next.isUnread ? "TRUE" : `NOT ${passedSql("message_wordings.id")}`;
  const entry = entryOf(named, "message_words.give_up", written);
  return { outcome: (await letGo(db, { ...named, holds, entry, now: written.now })) ? "let_go" : "conflict" };
}

/**
 * Leaves the words going out for the ones that did before them, at once: WhatsApp has passed those, or they are the
 * code's. They stay until ops approve others: newer words on their way go too, or would take over once passed.
 */
export async function goBack(
  db: D1Database,
  { flows, ...named }: Named & { readonly own?: OwnWords; readonly flows: readonly FlowInForce[] },
  written: Written,
): Promise<WordsLetGo> {
  const { goingRevision, before } = await messageWords(db, named.message);
  if (goingRevision !== named.revision) return { outcome: "conflict" };
  if (before === null) return { outcome: "only_ones" };
  if (!mayBeSaid(before, named.own)) return { outcome: "visit_day" };
  if (areUntrue(before, named.message, flows)) return { outcome: "untrue" };
  // The ones before go out at once, so a wait published since they were read makes this one lose.
  const holds = `id = ${inForceSql("message_wordings.message")} AND NOT EXISTS (SELECT 1 FROM json_each(?4) f
    WHERE f.value ->> 'version' IS NOT (SELECT MAX(v.version) FROM flow_versions v
      WHERE v.flow_id = f.value ->> 'id' AND v.live_at IS NOT NULL))`;
  const binds = [JSON.stringify(flows.map(({ id, version }) => ({ id, version })))];
  const entry = entryOf(named, "message_words.go_back", written);
  const isLetGo = await letGo(db, { ...named, holds, binds, withNewer: true, entry, now: written.now });
  return { outcome: isLetGo ? "let_go" : "conflict" };
}
