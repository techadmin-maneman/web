// A message's words as the server has them, read as its drawer opens (./MessageDrawer.tsx), and what may be done with
// them: changed, approved in both languages, discarded, and left for the ones before.

import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { said as copy } from "../content/said.ts";
import { useAccess } from "../lib/access.ts";
import { staffName, whoWords } from "../lib/who.ts";
import type { FlowPage, FlowView } from "./flow-view.ts";
import { hasBoth, lastSet, mayLetGo, mayTry, type MessageWords } from "./message-said.ts";
import { messageWordsApi as api } from "./message-words-api.ts";
import { deniedWords } from "./publish-words.ts";
import type { Language } from "./said.ts";

type Answered = Awaited<ReturnType<typeof api.words>>;
type Refused = Extract<Answered, { ok: false }>;
type InEach = Pick<MessageWords["going"], "en" | "hi">;

/** Why words were not approved or gone back to: by the flow open, where its waits are what denies them. */
export function refusedWords(refused: Refused, flow: FlowView, message: string, words: InEach | null): string {
  const isUntrue = refused.fields.includes("text.untrue");
  const texts = [words?.en, words?.hi].flatMap((each) => each?.text ?? []);
  return (isUntrue ? deniedWords(flow, message, texts) : null) ?? errorText(copy.errors, refused);
}

/** Whether new words as they stand may be approved: a whole draft, or ones that never reached WhatsApp. */
const mayApprove = (words: MessageWords): boolean =>
  (words.standing === "draft" && hasBoth(words)) || words.standing === "not_received";

/** Said over the words once somebody else left nothing of them to approve. */
function overWords(now: MessageWords, before: MessageWords): string {
  if (now.standing === "draft") return movedWords(now, before);
  if (now.standing === "unreadable") return copy.discard.moved;
  if (now.standing !== null) return copy.approve.approved;
  if (now.going.revision === before.going.revision) return copy.approve.discarded;
  const isOut = (["en", "hi"] as const).every((each) => now.going[each]?.text === before.new?.[each]?.text);
  return isOut ? copy.approve.approved : copy.discard.moved;
}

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

interface Writing {
  readonly message: string;
  readonly flow: FlowView;
  readonly outcome: ReturnType<typeof useOutcome>;
  /** Shows the words as an answer has them; null where it has none. */
  readonly take: (answer: Answered) => Promise<MessageWords | null>;
  readonly readAgain: () => Promise<MessageWords | null>;
  readonly closeApproval: () => void;
}

/** What is done with the words as they were read. Refused as others stand there by then, it reads those and says so. */
function writesOf({ message, flow, outcome, take, readAgain, closeApproval }: Writing) {
  const { setMoved, setLate, setRefusal, start } = outcome;
  const approve = async (seen: MessageWords) => {
    start();
    const answer = await api.approve(message, seen.revision ?? "");
    if (answer.ok) {
      closeApproval();
      await take(answer);
      return;
    }
    if (answer.code !== "superseded") {
      setRefusal(refusedWords(answer, flow, message, seen.new));
      return;
    }
    const now = await readAgain();
    if (now === null || mayApprove(now)) {
      setMoved(movedWords(now, seen));
      return;
    }
    closeApproval();
    setLate(overWords(now, seen));
  };
  const letGo = async (
    ask: () => Promise<Answered>,
    late: (now: MessageWords | null) => string | null,
    words: InEach | null,
  ) => {
    start();
    const answer = await ask();
    if (answer.ok) await take(answer);
    else if (answer.code === "superseded") setLate(late(await readAgain()));
    else setRefusal(refusedWords(answer, flow, message, words));
  };
  const discard = (seen: MessageWords) =>
    letGo(
      () => api.discard(message, seen.revision ?? ""),
      (now) => lateWords(now, seen),
      null,
    );
  const goBack = (seen: MessageWords) =>
    letGo(
      () => api.goBack(message, seen.going.revision ?? ""),
      () => copy.discard.moved,
      seen.history[1] ?? null,
    );
  return { approve, discard, goBack };
}

/** `reread` reads the flow again, whose steps and checks tell of these words too. */
export function useMessageWords(message: string, { flow, reread }: Pick<FlowPage, "flow" | "reread">) {
  const { mayCall } = useAccess();
  const read = useCallback(() => api.words(message), [message]);
  const [loaded, retry, answered] = useLoad(read, `message words ${message}`);
  const words = valueOfLoad(loaded)?.message ?? null;
  const [isApproving, setApproving] = useState(false);
  const outcome = useOutcome();
  const { moved, late, setLate, refusal, start } = outcome;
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
  const { approve, discard, goBack } = writesOf({
    ...{ message, flow, outcome, take },
    readAgain: async () => take(await read()),
    closeApproval: () => {
      setApproving(false);
    },
  });
  const asOne = (write: (seen: MessageWords) => Promise<void>) => (seen: MessageWords) => once(() => write(seen));
  /** The words changed as a test of them was asked for: read again, for whoever asked to read first. */
  const testMoved = async () => {
    await take(await read());
    setLate(copy.test.moved);
  };

  const mayKeep = isOpen && standing !== "with_whatsapp" && standing !== "unreadable";
  const canApprove = isOpen && mayApprove(words) && mayCall("POST /api/message-words/{message}/approve");
  return {
    loaded,
    retry,
    words,
    busy,
    refusal,
    moved,
    late,
    keep: mayKeep && mayCall("PATCH /api/message-words/{message}") ? keep : null,
    approve: canApprove ? asOne(approve) : null,
    discard: isOpen && mayLetGo(words) && mayCall("POST /api/message-words/{message}/give-up") ? asOne(discard) : null,
    goBack:
      isOpen && words.going.revision !== null && mayCall("POST /api/message-words/{message}/go-back")
        ? asOne(goBack)
        : null,
    mayTest: isOpen && mayTry(words) && mayCall("POST /api/message-words/{message}/test"),
    startTest: start,
    testMoved,
    // Approved or discarded by someone else meanwhile, there is nothing left to approve.
    isApproving: isApproving && canApprove,
    openApproval: (isOn: boolean) => {
      start();
      setApproving(isOn);
    },
  };
}
