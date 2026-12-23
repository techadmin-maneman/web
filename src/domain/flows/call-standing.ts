// What a flow's call says now, the words that wait after those, and the ones it said before: its words are kept a
// version at a time (./call-wordings.ts), and a call is placed with the ones its flow holds, so where they stand is read
// from both.

import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { callWordsOf, sameCallWords, type CallStep } from "../../policy/flow-words.ts";
import { FlowDefinition, type CallWords } from "../../policy/flows.ts";
import type { Did } from "../messages/wordings.ts";
import { allCallWordings, type CallAt, type CallWording } from "./call-wordings.ts";

export interface InFlow {
  /** The newest version as it is stored, the draft where there is one. */
  readonly text: string;
  readonly newest: FlowDefinition;
  readonly live: FlowDefinition;
}

/** The flow as its next version begins; null where there is none in force, or one cannot be read. */
export async function inFlow(db: D1Database, flow: string): Promise<InFlow | null> {
  // Only the newest version may be a draft, so the two newest hold both.
  const { results } = await db
    .prepare("SELECT definition, live_at FROM flow_versions WHERE flow_id = ?1 ORDER BY version DESC LIMIT 2")
    .bind(flow)
    .all<Pick<Rows["flow_versions"], "definition" | "live_at">>();
  const [newest] = results;
  const live = results.find((row) => row.live_at !== null);
  if (newest === undefined || live === undefined) return null;
  const read = (text: string) => storedJson(FlowDefinition, text, "flow_versions.definition");
  try {
    return { text: newest.definition, newest: read(newest.definition), live: read(live.definition) };
  } catch {
    return null;
  }
}

export const callIn = ({ steps }: FlowDefinition, id: string): CallStep | undefined =>
  steps.find((step): step is CallStep => step.kind === "call" && step.id === id);

/** Words a flow holds, with who approved them; nobody and no revision for ones that came with the flow. */
interface Held {
  readonly words: CallWords;
  readonly approved: Did | null;
  readonly revision: string | null;
}

export interface CallStanding {
  /** What clients hear now; null where the version in force has no such call. */
  readonly going: Held | null;
  /**
   * The words after those: `isDraft` until they are approved, then waiting for the flow to be published. Null where
   * nothing waits.
   */
  readonly next: (Held & { readonly set: Did | null; readonly isDraft: boolean }) | null;
  /** The words approved, from those clients hear now back; none before the call is in force. */
  readonly past: readonly CallWording[];
  /** The newest words as they stand, which a change names; null where there are none. */
  readonly revision: string | null;
}

/** Approved words by what they say; the newest of two that say the same. */
const wordingOf = (approved: readonly CallWording[], words: CallWords): CallWording | undefined =>
  approved.findLast((each) => sameCallWords(each.words, words));

/** Those in force, then each approved before them, newest first; none where nobody approved the ones in force. */
export function pastFrom(approved: readonly CallWording[], live: CallWords): readonly CallWording[] {
  const inForce = wordingOf(approved, live);
  return inForce === undefined ? [] : approved.slice(0, approved.indexOf(inForce) + 1).toReversed();
}

export async function callStanding(db: D1Database, at: CallAt): Promise<CallStanding> {
  const [wordings, flow] = await Promise.all([allCallWordings(db, at), inFlow(db, at.flow)]);
  const approved = wordings.filter((each) => each.approved !== null);
  const newest = wordings.at(-1) ?? null;
  const live = flow === null ? undefined : callIn(flow.live, at.step);
  const drafted = flow === null ? undefined : callIn(flow.newest, at.step);
  const heldAs = (step: CallStep) => {
    const {
      words,
      approved: by,
      revision,
      set,
    } = wordingOf(approved, step) ?? {
      words: callWordsOf(step),
      approved: null,
      revision: null,
      set: null,
    };
    return { words, approved: by, revision, set };
  };
  const nextOf = (): CallStanding["next"] => {
    if (newest?.approved === null) return { ...newest, isDraft: true };
    if (drafted !== undefined) {
      return live !== undefined && sameCallWords(live, drafted) ? null : { ...heldAs(drafted), isDraft: false };
    }
    // Written before the flow has the step, which takes them as it comes.
    return live === undefined && newest !== null ? { ...newest, isDraft: false } : null;
  };
  return {
    going: live === undefined ? null : heldAs(live),
    next: nextOf(),
    past: live === undefined ? [] : pastFrom(approved, live),
    revision: newest?.revision ?? null,
  };
}
