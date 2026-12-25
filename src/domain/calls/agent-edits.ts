// What somebody changed of an agent of ours at the calling provider, as it is kept to read
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md).

import { AGENT_WORDS_AT_MOST, briefChanged, maySayPrice, type AgentWords } from "../../policy/call-agents.ts";
import { LONGEST } from "../../policy/call-kind-words.ts";
import type { Edited, ResultChange } from "../../providers/calling/agents.ts";
import type { Keeping } from "./keeping-agents.ts";

/** What the agent was sent: the brief of its kind's version, and all its words. */
interface Sent {
  readonly brief: string;
  readonly words: readonly AgentWords[];
}

/** The most of one change's words that is kept to read, whatever was put there: all an agent of ours has, twice. */
const KEPT_AT_MOST = 2 * AGENT_WORDS_AT_MOST;
/** What was changed by the provider's names for it, cut where it is longer than any words of ours. */
function saidIn(edits: readonly Edited[]): { readonly part: string; readonly now: string }[] {
  let left = KEPT_AT_MOST;
  return edits.map(({ part, now }) => {
    const kept = now.slice(0, left);
    left -= kept.length;
    return { part: part.slice(0, 200), now: kept };
  });
}

/**
 * What was changed by our own names for it, each once: both languages' prompts hold the one brief. Whoever sees the kind
 * reads these, so one that may hold a price is only said to be changed, and so is one longer than any brief may be.
 */
function partsOf(edits: readonly Edited[], { brief, words }: Sent): { readonly part: string; readonly now: string }[] {
  const parts = new Map<string, string>();
  const add = (part: string, now: string): void => {
    if (!parts.has(part)) parts.set(part, now);
  };
  for (const { ours } of edits) {
    const part = ours === undefined || ours.part === "words" ? "brief" : ours.part;
    const now = ours?.part === "words" ? briefChanged(ours.text, brief, words) : (ours?.text ?? null);
    if (now === null || now.length > 2 * LONGEST.brief || maySayPrice(now, words, brief)) add("other", "");
    else add(part, now);
  }
  return Array.from(parts, ([part, now]) => ({ part, now }));
}

/** A question changed at the provider, which holds none of the words the console shows. */
export const asEdits = (changes: readonly ResultChange[]): Edited[] =>
  changes.map(({ name }) => ({ part: name, now: "" }));

/** Keeps what was changed of a kind's agent, where `when` is so as it is written. */
export const keepEdits = (
  { db, keeper, now }: Keeping,
  { kind, edits, sent }: { readonly kind: string; readonly edits: readonly Edited[]; readonly sent: Sent },
  when: "it was marked" | "none waits",
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO call_agent_edits (id, kind_id, provider, edits, parts, found_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE ${
         when === "it was marked"
           ? "changes() = 1"
           : "NOT EXISTS (SELECT 1 FROM call_agent_edits WHERE kind_id = ?2 AND provider = ?3 AND put_back_at IS NULL)"
       }`,
    )
    .bind(
      crypto.randomUUID(),
      kind,
      keeper.name,
      JSON.stringify(saidIn(edits)),
      JSON.stringify(partsOf(edits, sent)),
      now.toISOString(),
    );

/** Says that ours is live again, of all that was changed of a kind's agent. */
export const ourWordsBack = ({ db, keeper, now }: Keeping, kind: string): D1PreparedStatement =>
  db
    .prepare(
      "UPDATE call_agent_edits SET put_back_at = ?3 WHERE kind_id = ?1 AND provider = ?2 AND put_back_at IS NULL",
    )
    .bind(kind, keeper.name, now.toISOString());
