// How the agent of a kind of call stands (docs/decisions/0457-an-agent-for-each-kind-of-call.md), as its page and the
// list say it: a badge, a fact and what to do, each only where it matters.

import type { RecordHead } from "../frame/PageHead.tsx";
import { useEffect } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { kindsApi, type Kind, type KindListed } from "./kinds-api.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

export type Agent = NonNullable<Kind["agent"]>;
type Badge = RecordHead["badges"][number];

/** Nothing where its calls go by what is approved. */
export function agentBadge(state: Agent["state"]): Badge | null {
  switch (state) {
    case "up_to_date":
      return null;
    case "updating":
      return { words: copy.agent.updating, tone: STATE_TONES.kind.updating };
    case "getting_ready":
      return { words: copy.agent.gettingReady, tone: STATE_TONES.kind.getting_ready };
    case "not_updated":
      return { words: copy.agent.notUpdated, tone: STATE_TONES.kind.not_updated };
  }
}

/** Whether somebody changed it at the provider and ours is not back yet: its calls go by neither version for sure. */
export const isTheirs = ({ changed_outside: changed }: Agent): boolean => changed !== null && changed.put_back === null;

/** Whether its calls go by the version approved: not while its agent is on its way to it, or has somebody else's words. */
export const isOnCalls = ({ agent }: Kind): boolean =>
  agent === null || (agent.state === "up_to_date" && !isTheirs(agent));

/** What its calls go by meanwhile, or when it was last brought up to date; nothing where a notice says it. */
export function agentFact(agent: Agent, today: string): string | null {
  if (agent.state === "up_to_date") return agent.synced === null ? null : copy.agent.upToDate(agent.synced, today);
  if (agent.state === "not_updated") return null;
  if (agent.waits) return copy.agent.waits;
  return isTheirs(agent) ? null : copy.agent.before;
}

/** What somebody is to do about it, in the list; nothing where it comes right by itself. */
export function agentToDo(agent: KindListed["agent"]): string | null {
  if (agent?.state === "not_updated" && agent.why === "refused") return copy.agent.toDo.refused;
  if (agent?.state === "not_updated" && agent.why === "too_long") return copy.agent.toDo.tooLong;
  return agent?.changed_outside === true ? copy.agent.toDo.outside : null;
}

const OUR_WORDS = ["opening_en", "opening_hi", "brief"] as const;
type OurWords = Partial<Record<(typeof OUR_WORDS)[number], string>>;

/** The words of ours somebody changed at the provider, as they were there, in the page's order. */
export const wordsOutside = ({ parts }: NonNullable<Agent["changed_outside"]>): OurWords =>
  Object.fromEntries(
    OUR_WORDS.flatMap((part) => {
      const changed = parts.find((each) => each.part === part);
      return changed === undefined ? [] : [[part, changed.now]];
    }),
  );
export const partsOutside = (words: OurWords) => OUR_WORDS.filter((part) => words[part] !== undefined);

const LOOK_EVERY_MS = 30_000;

/**
 * Looks again at an agent that is on its way until it is there, so the page says so by itself. Of the kind read again
 * only its agent is taken: what somebody else changed is told where a change of one's own is refused.
 */
export function useAgentOnItsWay(kind: Kind, onKind: (kind: Kind) => void): void {
  const { agent } = kind;
  const isOnItsWay =
    agent !== null && (agent.state === "updating" || agent.state === "getting_ready" || isTheirs(agent));
  useEffect(() => {
    if (!isOnItsWay) return;
    let isOver = false;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const answer = await kindsApi.kind(kind.id);
      if (isOver || !answer.ok) return;
      const { kind: now } = answer.body;
      if (now.revision !== kind.revision || now.live?.version !== kind.live?.version) return;
      onKind({ ...kind, agent: now.agent });
    };
    const timer = window.setInterval(() => void look(), LOOK_EVERY_MS);
    return () => {
      isOver = true;
      window.clearInterval(timer);
    };
  }, [isOnItsWay, kind, onKind]);
}
