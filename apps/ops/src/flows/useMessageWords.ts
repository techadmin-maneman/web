// A message's words as the server has them, read as its drawer opens (./MessageDrawer.tsx), and what may be done with
// them: changed, approved in both languages, discarded, and left for the ones before.

import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { said as copy } from "../content/said.ts";
import { useAccess } from "../lib/access.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { hasBoth, lastSet, mayLetGo, mayTry, type MessageWords } from "./message-said.ts";
import { messageWordsApi as api } from "./message-words-api.ts";
import type { Language } from "./said.ts";

type Answered = Awaited<ReturnType<typeof api.words>>;

/** Said over the words once they are no longer as they were read: by whom, where the change says. */
export function movedWords(now: MessageWords | null, before: MessageWords): string {
  const last = now === null ? null : lastSet(now);
  if (last === null || last.at === lastSet(before)?.at) return copy.approve.moved;
  return copy.approve.changed(staffName(whoWords(last.by)), copy.languages[last.language], last.at);
}

/** Said once discarding was refused; null where somebody else discarded them first, as nothing is left to say. */
function lateWords(now: MessageWords | null, before: MessageWords): string | null {
  if (now?.standing !== null) return copy.discard.moved;
  return now.going.revision === before.going.revision ? null : copy.discard.late;
}

/** What is said of the last write, in the approval, over the words and in the foot; `start` clears it for the next. */
function useOutcome() {
  const [moved, setMoved] = useState<string | null>(null);
  const [late, setLate] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const start = () => {
    setMoved(null);
    setLate(null);
    setRefusal(null);
  };
  return { moved, setMoved, late, setLate, refusal, setRefusal, start };
}

/** `reread` reads the flow again, whose steps and checks tell of these words too. */
export function useMessageWords(message: string, reread: () => Promise<void>) {
  const { mayCall } = useAccess();
  const read = useCallback(() => api.words(message), [message]);
  const [loaded, retry, answered] = useLoad(read, `message words ${message}`);
  const words = valueOfLoad(loaded)?.message ?? null;
  const [isApproving, setApproving] = useState(false);
  const { moved, setMoved, late, setLate, refusal, setRefusal, start } = useOutcome();
  const [busy, once] = useOneAtATime();

  const take = async (answer: Answered): Promise<MessageWords | null> => {
    if (!answer.ok) return null;
    answered(answer.body);
    await reread();
    return answer.body.message;
  };
  const isOpen = words !== null && !words.locked;
  const standing = words?.standing ?? null;

  const keep = async (language: Language, text: string, labels: readonly string[]): Promise<string | null> => {
    if (words === null) return null;
    const { revision, going } = words;
    const given = { language, text, labels: [...labels], revision, going_revision: going.revision };
    const answer = await api.keep(message, given);
    // Read again, so the next press names the words as they stand; what was typed stays in its box.
    if (!answer.ok && answer.code === "superseded") await take(await read());
    if (!answer.ok) return errorText(copy.errors, answer);
    setLate(null);
    await take(answer);
    return null;
  };
  const approve = (seen: MessageWords) =>
    once(async () => {
      start();
      const answer = await api.approve(message, seen.revision ?? "");
      if (!answer.ok && answer.code === "superseded") setMoved(movedWords(await take(await read()), seen));
      else if (!answer.ok) setRefusal(errorText(copy.errors, answer));
      else {
        setApproving(false);
        await take(answer);
      }
    });
  /** Lets words go. Refused as others stand there by then, it reads those and says so. */
  const letGo = (ask: () => Promise<Answered>, late: (now: MessageWords | null) => string | null) =>
    once(async () => {
      start();
      const answer = await ask();
      if (answer.ok) await take(answer);
      else if (answer.code === "superseded") setLate(late(await take(await read())));
      else setRefusal(errorText(copy.errors, answer));
    });
  const discard = (seen: MessageWords) =>
    letGo(
      () => api.discard(message, seen.revision ?? ""),
      (now) => lateWords(now, seen),
    );
  const goBack = (seen: MessageWords) =>
    letGo(
      () => api.goBack(message, seen.going.revision ?? ""),
      () => copy.discard.moved,
    );

  const mayKeep = isOpen && standing !== "with_whatsapp" && standing !== "unreadable";
  const isToApprove = (standing === "draft" && words !== null && hasBoth(words)) || standing === "not_received";
  const canApprove = isOpen && isToApprove && mayCall("POST /api/message-words/{message}/approve");
  return {
    loaded,
    retry,
    words,
    busy,
    refusal,
    moved,
    late,
    keep: mayKeep && mayCall("PATCH /api/message-words/{message}") ? keep : null,
    approve: canApprove ? approve : null,
    discard: isOpen && mayLetGo(words) && mayCall("POST /api/message-words/{message}/give-up") ? discard : null,
    goBack:
      isOpen && words.going.revision !== null && mayCall("POST /api/message-words/{message}/go-back") ? goBack : null,
    mayTest: isOpen && mayTry(words) && mayCall("POST /api/message-words/{message}/test"),
    // Approved or discarded by someone else meanwhile, there is nothing left to approve.
    isApproving: isApproving && canApprove,
    openApproval: (isOn: boolean) => {
      start();
      setApproving(isOn);
    },
  };
}
