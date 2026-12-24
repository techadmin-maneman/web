// A call's words as the server has them, read as its drawer opens (./CallDrawer.tsx), and what may be done with them:
// changed, approved in both languages, discarded, and left for the ones before.

import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { callSaid } from "../content/call-said.ts";
import { said as copy } from "../content/said.ts";
import { useAccess } from "../lib/access.ts";
import {
  hasBoth,
  lateWords,
  movedWords,
  overWords,
  testedOf,
  wordsFrom,
  type CallStanding,
  type CallWords,
} from "./call-said.ts";
import { callWordsApi as api, type CallAt } from "./call-words-api.ts";
import { useOutcome } from "./useOutcome.ts";

type Answered = Awaited<ReturnType<typeof api.words>>;
type Kept = { readonly ok: true } | ({ readonly ok: false } & Failure);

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

/** The words as the server has them. `take` shows what it answered, and `reread` reads their flow again after it. */
function useRead(flow: string, step: string, reread: () => Promise<void>) {
  const read = useCallback(() => api.words({ id: flow, step }), [flow, step]);
  const [loaded, retry, answered] = useLoad(read, `call words ${flow} ${step}`);
  const take = async (answer: Answered): Promise<CallStanding | null> => {
    if (!answer.ok) return null;
    answered(answer.body);
    await reread();
    return answer.body.call;
  };
  return { loaded, retry, read, take, call: valueOfLoad(loaded)?.call ?? null };
}

interface LettingGo {
  readonly at: CallAt;
  readonly outcome: ReturnType<typeof useOutcome>;
  readonly once: ReturnType<typeof useOneAtATime>[1];
  readonly take: (answer: Answered) => Promise<CallStanding | null>;
  readonly readAgain: () => Promise<CallStanding | null>;
}

/** How words are left for others: the new ones discarded, or those heard now for the ones before. */
function lettingGo({ at, outcome, once, take, readAgain }: LettingGo) {
  const { setLate, setRefusal, start } = outcome;
  /** Lets words go. Refused as others stand there by then, it reads those and says so. */
  const letGo = (
    ask: () => Promise<Answered>,
    late: (now: CallStanding | null) => string | null,
    refused: (why: string) => void,
  ) =>
    once(async () => {
      start();
      const answer = await ask();
      if (answer.ok) await take(answer);
      else if (answer.code === "superseded") setLate(late(await readAgain()));
      else refused(errorText(callSaid.errors, answer));
    });
  const discard = (seen: CallStanding) =>
    letGo(
      () => api.discard(at, seen.revision ?? ""),
      (now) => lateWords(now, seen),
      setRefusal,
    );
  const goBack = (seen: CallStanding) =>
    letGo(
      () => api.goBack(at, { revision: seen.revision ?? "", going_revision: seen.going?.revision ?? "" }),
      () => copy.discard.moved,
      // In the foot it would cover the row that was pressed.
      setLate,
    );
  return { discard, goBack };
}

/** `reread` reads the flow again, whose steps and checks tell of these words too. */
export function useCallWords(flow: string, step: string, reread: () => Promise<void>) {
  const { mayCall } = useAccess();
  const { loaded, retry, read, take, call } = useRead(flow, step, reread);
  const [isApproving, setApproving] = useState(false);
  const outcome = useOutcome();
  const { moved, setMoved, late, setLate, refusal, setRefusal, start } = outcome;
  const [busy, once] = useOneAtATime();
  const at = { id: flow, step };

  /** Keeps a part of the words, the rest as they stand. */
  const keep = async (part: Partial<CallWords>): Promise<Kept> => {
    const words = call === null ? null : wordsFrom(call);
    if (call === null || words === null) return { ok: true };
    const answer = await api.keep(at, { words: { ...words, ...part }, revision: call.revision });
    // Read again, so the next press names the words as they stand; what was typed stays in its box.
    const now = !answer.ok && answer.code === "superseded" ? await take(await read()) : null;
    if (now !== null && !mayDo(now, mayCall).keep) return { ok: false, code: "not_changeable" };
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
        const now = await take(await read());
        if (now === null || mayDo(now, mayCall).approve) setMoved(movedWords(now, seen));
        else {
          setApproving(false);
          setLate(overWords(now, seen));
        }
      } else setRefusal(errorText(callSaid.errors, answer));
    });
  const { discard, goBack } = lettingGo({ at, outcome, once, readAgain: async () => take(await read()), take });

  /** The words changed as a test of them was asked for: read again, for whoever asked to read first. */
  const testMoved = async () => {
    await take(await read());
    setLate(copy.test.moved);
  };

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
    startTest: start,
    testMoved,
    // Approved or discarded by someone else meanwhile, there is nothing left to approve.
    isApproving: isApproving && may.approve,
    openApproval: (isOn: boolean) => {
      start();
      setApproving(isOn);
    },
  };
}
