// A message whose words the console reads, changes and tries on the team (docs/decisions/0442-new-wording-goes-to-whatsapp.md):
// one a flow sends, or one ops wrote.

import { isKnownTemplate } from "../../config/message-templates.ts";
import type { Logger } from "../../log.ts";
import { isOwnMessage, type WordedMessage } from "../../policy/own-messages.ts";
import { flowMessages, hidesALock, type SentBy } from "../messages/flow-messages.ts";
import { ownMessage, type OwnMessageRow } from "../messages/own-messages.ts";
import { sendingIn, type FlowInForce } from "../messages/words-in-time.ts";
import { listFlows } from "./flows.ts";

export interface HeldMessage {
  readonly message: WordedMessage;
  /** What it is, for one ops wrote, about a visit where every flow that sends it is; null for the app's own. */
  readonly own: OwnMessageRow | null;
  /** The flow and the step that send it; null for one ops wrote that is in no flow yet. */
  readonly sentBy: SentBy | null;
  /** Whether no one may change its words. */
  readonly locked: boolean;
  /** The flows that send it now. */
  readonly flows: readonly FlowInForce[];
}

/** A message a flow sends, by the step that does, or one ops wrote, in a flow or not; null for any other. */
export async function heldMessage(
  { db, now, log }: { readonly db: D1Database; readonly now: Date; readonly log: Logger },
  message: string,
): Promise<HeldMessage | null> {
  if (!isKnownTemplate(message) && !isOwnMessage(message)) return null;
  const [flows, own] = await Promise.all([
    listFlows(db, now, log),
    isOwnMessage(message) ? ownMessage(db, message) : null,
  ]);
  const sent = flowMessages(flows).get(message);
  if (own === null && (sent === undefined || isOwnMessage(message))) return null;
  return {
    message,
    own: own && { ...own, aboutVisit: sent?.aboutVisit ?? own.aboutVisit },
    sentBy: sent ?? null,
    locked: sent?.locked ?? flows.some(hidesALock),
    flows: sendingIn(flows, message),
  };
}
