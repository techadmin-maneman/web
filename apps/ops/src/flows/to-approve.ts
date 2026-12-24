// A step's words as they are approved with a flow's others (./ApproveAll.tsx), a message's and a call's alike: read,
// shown, approved by the words read, and told of where someone changed them first.

import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { callSaid } from "../content/call-said.ts";
import { said as copy } from "../content/said.ts";
import { saidOf as callSays } from "./CallDrawer.tsx";
import { movedWords as movedCall, type CallStanding } from "./call-said.ts";
import { callWordsApi, type CallAt } from "./call-words-api.ts";
import { saidOf as messageSays } from "./MessageDrawer.tsx";
import { isToApprove, type MessageWords } from "./message-said.ts";
import { messageWordsApi } from "./message-words-api.ts";
import type { StepSaid, ToApprove } from "./said.ts";
import { movedWords as movedMessage } from "./useMessageWords.ts";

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

export const saidIn = (words: ReadWords): StepSaid =>
  "message" in words ? messageSays(words.message, null) : callSays(words.call, null);

export const approveWords = (words: ReadWords) =>
  "message" in words
    ? messageWordsApi.approve(words.message.message, words.message.revision ?? "")
    : callWordsApi.approve(words.at, words.call.revision ?? "");

/** Why one of them was refused, its step named where the words are at fault: the refusal stands beneath them all. */
export function refusedWords(words: ReadWords, answer: Failure): string {
  const why = "message" in words ? errorText(copy.errors, answer) : errorText(callSaid.errors, answer);
  return answer.code === "invalid_request" ? callSaid.refused(words.name, why) : why;
}

/** What is said over words that are no longer as they were read. */
export function movedSince(now: ReadWords | undefined, seen: ReadWords): string {
  if ("message" in seen) return movedMessage(now !== undefined && "message" in now ? now.message : null, seen.message);
  return movedCall(now !== undefined && "call" in now ? now.call : null, seen.call);
}
