// A step's words as they are approved with a flow's others (./ApproveAll.tsx), a message's and a call's alike: read,
// shown, approved by the words read, and told of where someone changed them first.

import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { callSaid } from "../content/call-said.ts";
import { said as copy } from "../content/said.ts";
import { saidOf as callSays } from "./CallDrawer.tsx";
import { movedWords as movedCall, overWords as overCall, type CallStanding } from "./call-said.ts";
import { callWordsApi, type CallAt } from "./call-words-api.ts";
import { kindsNamed } from "./finds.ts";
import type { FlowView } from "./flow-view.ts";
import { saidOf as messageSays } from "./MessageDrawer.tsx";
import { isToApprove, type MessageWords } from "./message-said.ts";
import { messageWordsApi } from "./message-words-api.ts";
import type { StepSaid, ToApprove } from "./said.ts";
import {
  movedWords as movedMessage,
  overWords as overMessage,
  refusedWords as refusedMessage,
} from "./useMessageWords.ts";

type Words = { readonly message: MessageWords } | { readonly call: CallStanding; readonly at: CallAt };
export type ReadWords = Words & { readonly id: string; readonly name: string };

/** Every step's words at once; the first that cannot be read tells for them all. */
export async function wordsOfAll(steps: readonly ToApprove[]) {
  const answers = await Promise.all(
    steps.map(async (step) => {
      const { name } = step;
      if ("template" in step) {
        const answer = await messageWordsApi.words(step.template);
        return answer.ok ? { ...answer, body: { id: step.template, name, message: answer.body.message } } : answer;
      }
      const at = step.call;
      const answer = await callWordsApi.words(at);
      return answer.ok ? { ...answer, body: { id: at.step, name, at, call: answer.body.call } } : answer;
    }),
  );
  const read: ReadWords[] = [];
  for (const answer of answers) {
    if (!answer.ok) return answer;
    read.push(answer.body);
  }
  return { ok: true, body: read } as const;
}

export const isOpen = (words: ReadWords): boolean =>
  "message" in words ? isToApprove(words.message) : words.call.standing === "draft";

export const saidIn = (words: ReadWords, flow: FlowView): StepSaid =>
  "message" in words ? messageSays(words.message, null) : callSays(words.call, { kinds: kindsNamed(flow), keep: null });

export const approveWords = (words: ReadWords) =>
  "message" in words
    ? messageWordsApi.approve(words.message.message, words.message.revision ?? "")
    : callWordsApi.approve(words.at, words.call.revision ?? "");

/** Why one of them was refused, its step named where its words are at fault: the refusal stands beneath them all. */
export function refusedWords(words: ReadWords, answer: Failure, flow: FlowView): string {
  const why =
    "message" in words
      ? refusedMessage(answer, flow, words.message.message, words.message.new)
      : errorText(callSaid.errors, answer);
  return answer.code !== "invalid_request" || why.includes(words.name) ? why : copy.approve.ofOne(words.name, why);
}

const revisionOf = (words: ReadWords): string | null =>
  "message" in words ? words.message.revision : words.call.revision;

/** What somebody else did to one of them since it was read: changed it, or left nothing of it to approve. */
function changeTo(now: ReadWords, seen: ReadWords): string | null {
  if (!isOpen(now) && !isOpen(seen)) return null;
  if (isOpen(now) && isOpen(seen) && revisionOf(now) === revisionOf(seen)) return null;
  if ("message" in seen) {
    if (!("message" in now)) return null;
    return (isOpen(now) ? movedMessage : overMessage)(now.message, seen.message);
  }
  return "call" in now ? (isOpen(now) ? movedCall : overCall)(now.call, seen.call) : null;
}

interface Pressed {
  /** Them all as they were last read. */
  readonly read: readonly ReadWords[];
  /** Those this press approved, before the one it stopped at. */
  readonly approved: readonly ReadWords[];
  readonly at: ReadWords;
}

/** What others did meanwhile to those last read, by name where there are several. */
export function changesTo(now: readonly ReadWords[], { read, approved, at }: Pressed): string | null {
  const isAlone = read.filter(isOpen).length === 1 && now.filter(isOpen).every(({ id }) => id === at.id);
  const told = read.flatMap((before) => {
    const each = now.find(({ id }) => id === before.id);
    if (each === undefined || (!isOpen(each) && approved.includes(before))) return [];
    const words = changeTo(each, before);
    if (words === null) return [];
    return isAlone ? words : copy.approve.ofOne(before.name, words);
  });
  return told.length === 0 ? null : told.join(" ");
}
