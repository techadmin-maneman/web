// What publishing a flow asks of the words in it that ops wrote (src/policy/flow-words.ts), read: each message's as
// WhatsApp has passed them, and each call's as they were approved.

import { wordProblems, type OwnMessage } from "../../policy/flow-words.ts";
import type { FlowDefinition } from "../../policy/flows.ts";
import { isOwnMessage, OWN_DETAILS, type OwnMessageId } from "../../policy/own-messages.ts";
import { needsVisit } from "../../policy/timed-messages.ts";
import { approvedCallWords } from "./call-wordings.ts";
import { ownMessage } from "../messages/own-messages.ts";
import { hasStop } from "../messages/template-form.ts";
import { wordedForms, wordsStatement } from "../messages/wording-in-force.ts";

async function messageAsPublished(db: D1Database, id: OwnMessageId): Promise<OwnMessage | null> {
  const message = await ownMessage(db, id);
  if (message === null) return null;
  const what = { kind: message.kind, needsVisit: needsVisit(message.copiedFrom) };
  const { results } = await wordsStatement(db, [id]).all();
  const forms = wordedForms(results);
  // Words whose rows cannot be read are none, as the sender takes them.
  if (forms === null || typeof forms === "string") return { ...what, words: null };
  const { en, hi } = forms;
  return {
    ...what,
    words: {
      // Filed as two kinds, they go as neither.
      category: en.category === hi.category ? en.category : `${en.category} and ${hi.category}`,
      hasStop: hasStop(en.buttons) && hasStop(hi.buttons),
      // A copy of one of the code's says that one's details, which are not ours by number.
      saysVisitDay: message.copiedFrom === null && [en, hi].some(({ takes }) => takes.includes(OWN_DETAILS.visit_day)),
    },
  };
}

/** Why a flow may not be published for the words ops wrote in it; empty where it may. */
export async function publishWordProblems(db: D1Database, flow: string, definition: FlowDefinition): Promise<string[]> {
  const ids = new Set(definition.steps.flatMap((step) => (step.kind === "message" ? [step.template] : [])));
  const own = [...ids].filter(isOwnMessage);
  const [read, calls] = await Promise.all([
    Promise.all(own.map(async (id) => [id, await messageAsPublished(db, id)] as const)),
    approvedCallWords(db, flow),
  ]);
  const messages = new Map(read.flatMap(([id, message]) => (message === null ? [] : [[id, message] as const])));
  return wordProblems(definition, { messages, calls });
}
