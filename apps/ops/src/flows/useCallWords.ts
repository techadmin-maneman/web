// A call's words as the server has them, read as its drawer opens (./CallDrawer.tsx), and what may be done with them:
// changed, approved in both languages, discarded, and left for the ones before.

import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { callSaid } from "../content/call-said.ts";
import { said as copy } from "../content/said.ts";
import { useAccess } from "../lib/access.ts";
import { hasBoth, lateWords, movedWords, testedOf, wordsFrom, type CallStanding, type CallWords } from "./call-said.ts";
import { callWordsApi as api } from "./call-words-api.ts";
import { useOutcome } from "./useOutcome.ts";

type Answered = Awaited<ReturnType<typeof api.words>>;
type Kept = { readonly ok: true } | Extract<Answered, { ok: false }>;

/** What may be done with the words as they stand, by whoever is looking. */
function mayDo(call: CallStanding | null, mayCall: ReturnType<typeof useAccess>["mayCall"]) {
  const isOpen = call !== null && !call.locked;
  return {
    keep: isOpen && mayCall("PATCH /api/flows/{id}/calls/{step}/words"),
    approve:
      isOpen &&
      call.standing === "draft" &&
      hasBoth(call) &&
      mayCall("POST /api/flows/{id}/calls/{step}/words/approve"),
    // Words are left for approved ones alone: for none where nobody has heard any yet, or nobody approved those heard.
    discard:
      isOpen &&
      call.standing !== null &&
      call.going !== null &&
      (call.standing === "approved" || call.going.approved !== null) &&
      mayCall("POST /api/flows/{id}/calls/{step}/words/give-up"),
    goBack: isOpen && call.history.length > 1 && mayCall("POST /api/flows/{id}/calls/{step}/words/go-back"),
    // While new words wait for a yes, a test would go in the old ones.
    test:
      isOpen &&
      call.calls_on &&
      call.standing !== "draft" &&
      (testedOf(call)?.revision ?? null) !== null &&
      mayCall("POST /api/flows/{id}/calls/{step}/test"),
  };
}

/** `reread` reads the flow again, whose steps and checks tell of these words too. */
export function useCallWords(flow: string, step: string, reread: () => Promise<void>) {
  const { mayCall } = useAccess();
  const read = useCallback(() => api.words({ id: flow, step }), [flow, step]);
  const [loaded, retry, answered] = useLoad(read, `call words ${flow} ${step}`);
  const call = valueOfLoad(loaded)?.call ?? null;
  const [isApproving, setApproving] = useState(false);
  const { moved, setMoved, late, setLate, refusal, setRefusal, start } = useOutcome();
  const [busy, once] = useOneAtATime();
  const at = { id: flow, step };

  const take = async (answer: Answered): Promise<CallStanding | null> => {
    if (!answer.ok) return null;
    answered(answer.body);
    await reread();
    return answer.body.call;
  };
  /** Keeps a part of the words, the rest as they stand. */
  const keep = async (part: Partial<CallWords>): Promise<Kept> => {
    const words = call === null ? null : wordsFrom(call);
    if (call === null || words === null) return { ok: true };
    const answer = await api.keep(at, { words: { ...words, ...part }, revision: call.revision });
    if (!answer.ok) return answer;
    start();
    await take(answer);
    return { ok: true };
  };
  const approve = (seen: CallStanding) =>
    once(async () => {
      start();
      const answer = await api.approve(at, seen.revision ?? "");
      if (answer.ok) {
        setApproving(false);
        await take(answer);
      } else if (answer.code === "superseded") {
        setMoved(movedWords(await take(await read()), seen));
      } else setRefusal(errorText(callSaid.errors, answer));
    });
  /** Lets words go. Refused as others stand there by then, it reads those and says so. */
  const letGo = (ask: () => Promise<Answered>, late: (now: CallStanding | null) => string | null) =>
    once(async () => {
      start();
      const answer = await ask();
      if (answer.ok) await take(answer);
      else if (answer.code === "superseded") setLate(late(await take(await read())));
      else setRefusal(errorText(callSaid.errors, answer));
    });
  const discard = (seen: CallStanding) =>
    letGo(
      () => api.discard(at, seen.revision ?? ""),
      (now) => lateWords(now, seen),
    );
  const goBack = (seen: CallStanding) =>
    letGo(
      () => api.goBack(at, { revision: seen.revision ?? "", going_revision: seen.going?.revision ?? "" }),
      () => copy.discard.moved,
    );

  const may = mayDo(call, mayCall);
  return {
    loaded,
    retry,
    call,
    busy,
    refusal,
    moved,
    late,
    keep: may.keep ? keep : null,
    approve: may.approve ? approve : null,
    discard: may.discard ? discard : null,
    goBack: may.goBack ? goBack : null,
    mayTest: may.test,
    // Approved or discarded by someone else meanwhile, there is nothing left to approve.
    isApproving: isApproving && may.approve,
    openApproval: (isOn: boolean) => {
      start();
      setApproving(isOn);
    },
  };
}
