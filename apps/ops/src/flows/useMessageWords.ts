// A message's words as the server has them, read as its drawer opens (./MessageDrawer.tsx), and what may be done with
// them: changed, approved in both languages, and discarded.

import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { said as copy } from "../content/said.ts";
import { useAccess } from "../lib/access.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { hasBoth, lastSet, type MessageWords } from "./message-said.ts";
import { messageWordsApi as api } from "./message-words-api.ts";
import type { Language } from "./said.ts";

type Answered = Awaited<ReturnType<typeof api.words>>;

/** Said over the words once they are no longer as they were read: by whom, where the change says. */
function movedWords(now: MessageWords | null, before: MessageWords): string {
  const last = now === null ? null : lastSet(now);
  if (last === null || last.at === lastSet(before)?.at) return copy.approve.moved;
  return copy.approve.changed(staffName(whoWords(last.by)), copy.languages[last.language], last.at);
}

/** Said once discarding was refused; null where somebody else discarded them first, as nothing is left to say. */
function lateWords(now: MessageWords | null, before: MessageWords): string | null {
  if (now?.standing !== null) return copy.discard.moved;
  return now.going.revision === before.going.revision ? null : copy.discard.late;
}

/** `reread` reads the flow again, whose steps and checks tell of these words too. */
export function useMessageWords(message: string, reread: () => Promise<void>) {
  const { mayCall } = useAccess();
  const read = useCallback(() => api.words(message), [message]);
  const [loaded, retry, answered] = useLoad(read, `message words ${message}`);
  const words = valueOfLoad(loaded)?.message ?? null;
  const [isApproving, setApproving] = useState(false);
  const [moved, setMoved] = useState<string | null>(null);
  const [late, setLate] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();

  const take = async (answer: Answered): Promise<MessageWords | null> => {
    if (!answer.ok) return null;
    answered(answer.body);
    await reread();
    return answer.body.message;
  };
  const start = () => {
    setMoved(null);
    setLate(null);
    setRefusal(null);
  };
  const isOpen = words !== null && !words.locked;
  const standing = words?.standing ?? null;

  const keep = async (language: Language, text: string, labels: readonly string[]): Promise<string | null> => {
    if (words === null) return null;
    const { revision, going } = words;
    const given = { language, text, labels: [...labels], revision, going_revision: going.revision };
    const answer = await api.keep(message, given);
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
  const discard = (seen: MessageWords) =>
    once(async () => {
      start();
      const answer = await api.discard(message, seen.revision ?? "");
      if (answer.ok) await take(answer);
      else if (answer.code === "superseded") setLate(lateWords(await take(await read()), seen));
      else setRefusal(errorText(copy.errors, answer));
    });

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
    discard: isOpen && standing !== null && mayCall("POST /api/message-words/{message}/give-up") ? discard : null,
    // Approved or discarded by someone else meanwhile, there is nothing left to approve.
    isApproving: isApproving && canApprove,
    openApproval: (isOn: boolean) => {
      start();
      setApproving(isOn);
    },
  };
}
